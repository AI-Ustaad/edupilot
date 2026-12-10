import { ConfigurationDashboardService } from '@/services/configuration-dashboard.service';
import { StaffRepository } from '@/repositories/staff.repository';
import { countStaffByDepartment } from '@/lib/aggregations/shared-metrics';

// StaffRepository only assigns adminDb at construction; staffAnalytics is
// driven by the overridden findAll below, so a bare stub is enough.
jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {},
  dbTimestamp: '2026-12-03T00:00:00Z',
}));

const config = {
  school: { name: 'Test School', curriculumId: 'federal' },
  academic: { subjects: ['Math'] },
} as any;

function arrayRepository(records: unknown[] = []) {
  return { getAll: jest.fn().mockResolvedValue(records) };
}

function buildService(staffList: any[] = [], departmentDocs: any[] = []) {
  return new ConfigurationDashboardService(
    { getConfiguration: jest.fn().mockResolvedValue(config) } as any,
    { findAllByTenant: jest.fn().mockResolvedValue([]) } as any,
    { getAll: jest.fn().mockResolvedValue([]) } as any,
    { findAllActive: jest.fn().mockResolvedValue([]) } as any,
    { countNonDeleted: jest.fn().mockResolvedValue(0) } as any,
    { findAll: jest.fn().mockResolvedValue(staffList) } as any,
    { findAll: jest.fn().mockResolvedValue([]) } as any,
    arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
    { getFeeStructures: jest.fn().mockResolvedValue([]) } as any,
    arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
    arrayRepository(departmentDocs) as any,
  );
}

describe('ConfigurationDashboardService', () => {
  test('counts unique class grades separately from the canonical section records', async () => {
    const sections = [
      { id: '10-a', classGrade: '10', sectionName: 'A' },
      { id: '10-b', classGrade: '10', sectionName: 'B' },
      { id: '11-a', classGrade: '11', sectionName: 'A' },
    ];
    const service = new ConfigurationDashboardService(
      { getConfiguration: jest.fn().mockResolvedValue(config) } as any,
      { findAllByTenant: jest.fn().mockResolvedValue([{ id: 'ay-1' }]) } as any,
      { getAll: jest.fn().mockResolvedValue(sections) } as any,
      { findAllActive: jest.fn().mockResolvedValue(sections) } as any,
      { countNonDeleted: jest.fn().mockResolvedValue(0) } as any,
      { findAll: jest.fn().mockResolvedValue([]) } as any,
      { findAll: jest.fn().mockResolvedValue([]) } as any,
      arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
      { getFeeStructures: jest.fn().mockResolvedValue([]) } as any,
      arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
    );

    const metrics = await service.getDashboardMetrics('tenant-a');

    expect(metrics.configuredClasses).toBe(2);
    expect(metrics.configuredSections).toBe(3);
  });

  // N38 (3 Dec 2026 audit): the Config dashboard hardcoded Departments 8
  // while the Departments page listed only 1 (General) — the distinct
  // departments among staff records. The dashboard must read the same
  // live source as the page: countStaffByDepartment over the staff list
  // (the N22 shared resolver), never a hardcoded figure and never the
  // departments collection count.
  describe('N38: configuredDepartments agrees with the Departments page', () => {
    test('0 staff -> 0 departments', async () => {
      const metrics = await buildService([]).getDashboardMetrics('tenant-a');
      expect(metrics.configuredDepartments).toBe(0);
    });

    test('shared departments collapse, unassigned staff fall back to General', async () => {
      const staff = [
        { id: 's1', department: 'Science' },
        { id: 's2', professional: { department: 'Science' } },
        { id: 's3' }, // no department anywhere -> "General"
        { id: 's4', department: '' },
      ];
      // s1+s2 share Science; s3+s4 fall back to General -> 2 distinct.
      const metrics = await buildService(staff).getDashboardMetrics('tenant-a');
      expect(metrics.configuredDepartments).toBe(2);
      expect(Object.keys(countStaffByDepartment(staff))).toEqual(
        expect.arrayContaining(['Science', 'General']),
      );
    });

    test('staff across several departments -> that many', async () => {
      const staff = [
        { id: 's1', department: 'Science' },
        { id: 's2', department: 'Mathematics' },
        { id: 's3', professional: { department: 'English' } },
        { id: 's4' }, // -> "General"
        { id: 's5', department: 'Science' },
      ];
      const metrics = await buildService(staff).getDashboardMetrics('tenant-a');
      expect(metrics.configuredDepartments).toBe(4);
    });

    test('the departments collection count never leaks in (8 provisioned, staff in 1)', async () => {
      const departmentDocs = Array.from({ length: 8 }, (_, i) => ({
        id: `d${i + 1}`,
        name: `Department ${i + 1}`,
        deleted: false,
      }));
      const staff = [
        { id: 's1', department: 'Science' },
        { id: 's2', department: 'Science' },
      ];
      const metrics = await buildService(staff, departmentDocs).getDashboardMetrics('tenant-a');
      expect(metrics.configuredDepartments).toBe(1);
    });

    test('agrees exactly with staffAnalytics.byDepartment for the same staff list', async () => {
      const staff = [
        { id: 's1', department: 'Science' },
        { id: 's2', professional: { department: 'Mathematics' } },
        { id: 's3' },
        { id: 's4', department: 'Science' },
      ];
      const metrics = await buildService(staff).getDashboardMetrics('tenant-a');

      const repo = new StaffRepository();
      (repo as any).findAll = jest.fn().mockResolvedValue(staff);
      const analytics = await repo.staffAnalytics('tenant-a');

      // The Departments page renders Object.keys(analytics.byDepartment);
      // the Config dashboard must show that same length.
      expect(metrics.configuredDepartments).toBe(Object.keys(analytics.byDepartment).length);
      expect(Object.keys(analytics.byDepartment).sort()).toEqual(
        ['General', 'Mathematics', 'Science'],
      );
      expect(metrics.configuredDepartments).toBe(3);
    });
  });
});
