/**
 * F4-residual: the filtered staff/student counts F4 introduced
 * (isCountedStaffRecord / StaffRepository.countActive, and the
 * Dashboard's `!deleted` student rule behind
 * StudentRepository.countNonDeleted) were still bypassed in three
 * places: lib/subscription.ts getTenantUsage used unfiltered
 * BaseRepository.count(), the Configuration Dashboard service used
 * unfiltered count() for students and raw findAll().length for staff,
 * and the Configuration Dashboard page invented 10/30/9/3/1 fallbacks
 * when a count was 0 or missing.
 *
 * Fixtures mirror the live 9 Dec 2026 roster shape: 9 real staff (one
 * terminated — status does NOT exclude a record, per F4), 1
 * bulk-soft-deleted (`deleted: true`) and 1 archived (`deletedAt`
 * only). The unfiltered methods are deliberately stubbed to return
 * DIFFERENT numbers (50 students / 10 staff) so a test that still calls
 * them fails instead of passing silently.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { ConfigurationDashboardService } from "@/services/configuration-dashboard.service";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {},
  dbTimestamp: "2026-12-03T00:00:00Z",
}));

// Repository mocks for lib/subscription.ts. The constructors are plain
// jest.fn()s; each getTenantUsage test wires the implementation in
// beforeEach (the factory cannot close over a const: the service module
// constructs its singleton at import time, before consts initialise).
// `count` (unfiltered) is stubbed per test to a different value from the
// filtered method, so a test that still calls it fails.
jest.mock("@/repositories/student.repository", () => ({
  StudentRepository: jest.fn(),
}));
jest.mock("@/repositories/staff.repository", () => ({
  StaffRepository: jest.fn(),
}));

import { getTenantUsage } from "@/lib/subscription";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";

const TENANT_ID = "tenant-f4-residual";

const config = {
  school: { name: "Test School", curriculumId: "federal" },
  academic: { subjects: ["Math"] },
} as any;

function arrayRepository(records: unknown[] = []) {
  return { getAll: jest.fn().mockResolvedValue(records) };
}

// 9 real roster records (one terminated — still counts, per F4), each
// in a department the Departments page would list.
const REAL_STAFF = [
  { id: "s1", fullName: "A", status: "active", department: "Science" },
  { id: "s2", fullName: "B", status: "active", department: "Science" },
  { id: "s3", fullName: "C", status: "active", department: "Mathematics" },
  { id: "s4", fullName: "D", status: "active", department: "English" },
  { id: "s5", fullName: "E", status: "active" }, // -> "General"
  { id: "s6", fullName: "F", status: "active", department: "Science" },
  { id: "s7", fullName: "G", status: "terminated", department: "Mathematics" },
  { id: "s8", fullName: "H", status: "on-leave", department: "English" },
  { id: "s9", fullName: "I", status: "active", department: "Science" },
];

// Must NOT be counted — and must not add their departments either.
const REMOVED_STAFF = [
  { id: "s10", fullName: "Bulk", status: "active", deleted: true, department: "GhostDept" },
  { id: "s11", fullName: "Arch", status: "archived", deletedAt: "2026-12-05T00:00:00.000Z", department: "ArchiveDept" },
];

function buildService(staffList: any[], studentCountValue: number) {
  const studentRepo = {
    countNonDeleted: jest.fn().mockResolvedValue(studentCountValue),
    // Unfiltered count: deliberately 50, so calling it fails the test.
    count: jest.fn().mockResolvedValue(50),
  };
  const service = new ConfigurationDashboardService(
    { getConfiguration: jest.fn().mockResolvedValue(config) } as any,
    { findAllByTenant: jest.fn().mockResolvedValue([]) } as any,
    { getAll: jest.fn().mockResolvedValue([]) } as any,
    { findAllActive: jest.fn().mockResolvedValue([]) } as any,
    studentRepo as any,
    { findAll: jest.fn().mockResolvedValue(staffList) } as any,
    { findAll: jest.fn().mockResolvedValue([]) } as any,
    arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
    { getFeeStructures: jest.fn().mockResolvedValue([]) } as any,
    arrayRepository() as any, arrayRepository() as any, arrayRepository() as any,
    arrayRepository() as any,
  );
  return { service, studentRepo };
}

describe("F4-residual: ConfigurationDashboardService counts", () => {
  it("counts 9 staff, not 11: deleted and archived records are excluded", async () => {
    const { service } = buildService([...REAL_STAFF, ...REMOVED_STAFF], 49);
    const metrics = await service.getDashboardMetrics(TENANT_ID);
    expect(metrics.configuredStaff).toBe(9);
    expect(metrics.configuredTeachers).toBe(9);
  });

  it("counts students via countNonDeleted, never the unfiltered count()", async () => {
    const { service, studentRepo } = buildService([...REAL_STAFF, ...REMOVED_STAFF], 49);
    const metrics = await service.getDashboardMetrics(TENANT_ID);
    expect(metrics.configuredStudents).toBe(49);
    expect(studentRepo.countNonDeleted).toHaveBeenCalledWith(TENANT_ID);
    expect(studentRepo.count).not.toHaveBeenCalled();
  });

  it("staffDepartments excludes departments only removed staff belong to", async () => {
    const { service } = buildService([...REAL_STAFF, ...REMOVED_STAFF], 49);
    const metrics = await service.getDashboardMetrics(TENANT_ID);
    // Science, Mathematics, English, General — not GhostDept/ArchiveDept.
    expect(metrics.configuredDepartments).toBe(4);
  });

  it("missing data reads 0, never 10 or 50", async () => {
    const { service } = buildService([], 0);
    const metrics = await service.getDashboardMetrics(TENANT_ID);
    expect(metrics.configuredStaff).toBe(0);
    expect(metrics.configuredTeachers).toBe(0);
    expect(metrics.configuredStudents).toBe(0);
    expect(metrics.configuredDepartments).toBe(0);
  });
});

describe("F4-residual: lib/subscription getTenantUsage", () => {
  let mockStudentRepo: { countNonDeleted: jest.Mock; count: jest.Mock };
  let mockStaffRepo: { countActive: jest.Mock; count: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    mockStudentRepo = { countNonDeleted: jest.fn(), count: jest.fn() };
    mockStaffRepo = { countActive: jest.fn(), count: jest.fn() };
    (StudentRepository as unknown as jest.Mock).mockImplementation(() => mockStudentRepo);
    (StaffRepository as unknown as jest.Mock).mockImplementation(() => mockStaffRepo);
  });

  it("uses countNonDeleted for students and countActive for staff", async () => {
    mockStudentRepo.countNonDeleted.mockResolvedValue(49);
    mockStudentRepo.count.mockResolvedValue(50);
    mockStaffRepo.countActive.mockResolvedValue(9);
    mockStaffRepo.count.mockResolvedValue(10);

    const usage = await getTenantUsage(TENANT_ID);

    expect(usage).toEqual({ studentsUsed: 49, staffUsed: 9 });
    expect(mockStudentRepo.countNonDeleted).toHaveBeenCalledWith(TENANT_ID);
    expect(mockStaffRepo.countActive).toHaveBeenCalledWith(TENANT_ID);
    expect(mockStudentRepo.count).not.toHaveBeenCalled();
    expect(mockStaffRepo.count).not.toHaveBeenCalled();
  });

  it("missing data reads 0, never 10 or 50", async () => {
    mockStudentRepo.countNonDeleted.mockResolvedValue(0);
    mockStaffRepo.countActive.mockResolvedValue(0);

    const usage = await getTenantUsage(TENANT_ID);

    expect(usage).toEqual({ studentsUsed: 0, staffUsed: 0 });
  });
});

describe("F4-residual: configuration-dashboard page fallbacks", () => {
  // The page is a client component whose data hook is covered by the
  // service tests above; pin the render rule at the source level: no
  // count rendered from `data` may fall back to an invented number.
  const pageSource = readFileSync(
    join(__dirname, "..", "..", "app", "(protected)", "admin", "configuration-dashboard", "page.tsx"),
    "utf-8"
  );

  it("no data count falls back to an invented number (10/30/9/3/1)", () => {
    expect(pageSource.match(/data\?\.\w+ \|\| [1-9][0-9]*/g)).toBeNull();
  });

  it("missing counts read 0", () => {
    for (const field of [
      "data?.academicYearCount ?? 0",
      "data?.configuredClasses ?? 0",
      "data?.configuredSections ?? 0",
      "data?.configuredSubjects ?? 0",
      "data?.configuredTeachers ?? 0",
      "data?.configuredStaff ?? 0",
      "data?.configuredStudents ?? 0",
      "data?.configuredRooms ?? 0",
      "data?.configuredBuildings ?? 0",
      "data?.configuredFacilities ?? 0",
    ]) {
      expect(pageSource).toContain(field);
    }
  });
});
