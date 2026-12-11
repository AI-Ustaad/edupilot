import { StudentService } from '@/services/StudentService';

describe('StudentService.student360', () => {
  test('derives the student graph from tenant-scoped attendance, fees, marks, behavior, and timeline data', async () => {
    const studentRepository = {
      findById: jest.fn().mockResolvedValue({
        id: 'student-1',
        tenantId: 'tenant-a',
        fullName: 'Ada Lovelace',
        classGrade: '10',
        section: 'A',
        metadata: {},
      }),
      timeline: jest.fn().mockResolvedValue([{ date: '2026-08-18', type: 'comment', title: 'Follow-up', description: 'Contacted guardian' }]),
    } as any;
    const sources = {
      attendance: {
        findByStudentId: jest.fn().mockResolvedValue([
          { status: 'Present' }, { status: 'Late' }, { status: 'Absent' },
        ]),
      },
      fees: {
        findByStudent: jest.fn().mockResolvedValue([
          { id: 'fee-1', amountPaid: 5000, status: 'paid' },
          { id: 'fee-2', amountPaid: 2000, status: 'pending' },
        ]),
      },
      marks: {
        findByStudent: jest.fn().mockResolvedValue([
          { id: 'mark-1', marksObtained: 80, totalMarks: 100 },
          { id: 'mark-2', percentage: 60, marksObtained: 30, totalMarks: 50 },
        ]),
      },
      behavior: {
        findByStudent: jest.fn().mockResolvedValue([{ id: 'behavior-1', points: -2 }, { id: 'behavior-2', points: 3 }]),
      },
    };
    const service = new StudentService(studentRepository, sources as any);

    const aggregate = await service.student360('tenant-a', 'student-1');

    expect(aggregate).toEqual(expect.objectContaining({
      attendance: expect.objectContaining({ present: 2, absent: 1, late: 1, percentage: 67 }),
      fees: expect.objectContaining({ totalDue: 7000, totalPaid: 5000, outstanding: 2000 }),
      marks: expect.objectContaining({ average: 70, exams: expect.arrayContaining([expect.objectContaining({ id: 'mark-1' })]) }),
      behavior: expect.objectContaining({ incidents: 1, logs: expect.arrayContaining([expect.objectContaining({ id: 'behavior-1' })]) }),
      timeline: [expect.objectContaining({ title: 'Follow-up' })],
    }));
    expect(sources.attendance.findByStudentId).toHaveBeenCalledWith('tenant-a', 'student-1');
    expect(sources.fees.findByStudent).toHaveBeenCalledWith('tenant-a', 'student-1');
    expect(sources.marks.findByStudent).toHaveBeenCalledWith('tenant-a', 'student-1');
    expect(sources.behavior.findByStudent).toHaveBeenCalledWith('student-1', 'tenant-a');
  });

  test('does not read dependent records when the student is outside the tenant', async () => {
    const repository = { findById: jest.fn().mockResolvedValue(null) } as any;
    const sources = {
      attendance: { findByStudentId: jest.fn() },
      fees: { findByStudent: jest.fn() },
      marks: { findByStudent: jest.fn() },
      behavior: { findByStudent: jest.fn() },
    };
    const service = new StudentService(repository, sources as any);

    await expect(service.student360('tenant-b', 'student-1')).resolves.toBeNull();
    expect(sources.attendance.findByStudentId).not.toHaveBeenCalled();
  });

  test('gracefully handles error from behavior source without crashing the student 360 aggregate', async () => {
    const studentRepository = {
      findById: jest.fn().mockResolvedValue({
        id: 'student-1',
        tenantId: 'tenant-a',
        fullName: 'Ada Lovelace',
        classGrade: '10',
        section: 'A',
        metadata: {},
      }),
      timeline: jest.fn().mockResolvedValue([]),
    };
    const firestoreError = new Error('FAILED_PRECONDITION: The query requires an index. You can create it via the Firebase Console or the Firebase CLI');
    Object.assign(firestoreError, { code: 'FAILED_PRECONDITION' });
    const sources = {
      attendance: { findByStudentId: jest.fn().mockResolvedValue([]) },
      fees: { findByStudent: jest.fn().mockResolvedValue([]) },
      marks: { findByStudent: jest.fn().mockResolvedValue([]) },
      behavior: { findByStudent: jest.fn().mockRejectedValue(firestoreError) },
    };
    const service = new StudentService(studentRepository as any, sources as any);

    const aggregate = await service.student360('tenant-a', 'student-1');
    expect(aggregate).not.toBeNull();
    expect(aggregate?.student.fullName).toBe('Ada Lovelace');
    expect(aggregate?.behavior).toEqual({ logs: [], incidents: 0 });
  });
});

describe('StudentService.update', () => {
  test('preserves omitted nested fields when applying a partial student update', async () => {
    const stored = {
      id: 'student-1',
      tenantId: 'tenant-a',
      admissionNumber: 'ADM-1',
      rollNumber: '7',
      cnic: '12345',
      fullName: 'Ada Lovelace',
      gender: 'Female',
      dob: '1815-12-10',
      classGrade: '10',
      section: 'A',
      admissionDate: '2025-04-01',
      phone: '111',
      email: 'guardian.ada@school.edu.pk',
      address: 'Existing address',
      guardianName: 'Existing guardian',
      guardianRelation: 'Parent',
      guardianPhone: '222',
      emergencyContactPhone: '333',
      bloodGroup: 'A+',
      medicalConditions: 'None',
      religion: 'None',
      nationality: 'PK',
      previousSchool: 'Existing school',
      status: 'Active',
      metadata: { version: 1, createdAt: 'created-at', source: 'web' },
    };
    const repository = {
      findById: jest.fn().mockResolvedValue(stored),
      update: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new StudentService(repository);

    await service.update('tenant-a', 'student-1', {
      contacts: { phone: '999', email: 'guardian.ada@school.edu.pk', address: 'Existing address' },
    } as any, 'admin-1');

    expect(repository.update).toHaveBeenCalledWith('student-1', expect.objectContaining({
      fullName: 'Ada Lovelace',
      classGrade: '10',
      section: 'A',
      guardianName: 'Existing guardian',
      phone: '999',
      metadata: expect.objectContaining({ createdAt: 'created-at' }),
    }), 'tenant-a');
  });
});

describe('StudentService.promote', () => {
  test('rejects cross-tenant students and only promotes valid tenant students', async () => {
    const repository = {
      batchFindByIds: jest.fn().mockResolvedValue([
        { id: 's1', tenantId: 'tenant-a', classGrade: '9', section: 'A' },
      ]),
      bulkUpdate: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new StudentService(repository);

    const result = await service.promote('tenant-a', ['s1', 's2-foreign'], '10', 'B', '2026-2027', 'user-1');

    expect(result.success).toBe(false);
    expect(result.promoted).toBe(1);
    expect(result.errors).toContain('Student s2-foreign not found or unauthorized for tenant');
    expect(repository.bulkUpdate).toHaveBeenCalledWith('tenant-a', ['s1'], expect.objectContaining({
      classGrade: '10',
      section: 'B',
    }));
  });
});

describe('StudentService.student360 attendance percentage [Item 5]', () => {
  const repo = {
    findById: jest.fn().mockResolvedValue({
      id: 'student-1', tenantId: 'tenant-a', fullName: 'Ada Lovelace',
      classGrade: '10', section: 'A', metadata: {},
    }),
    timeline: jest.fn().mockResolvedValue([]),
  } as any;
  const sourcesWith = (attendance: any[]) => ({
    attendance: { findByStudentId: jest.fn().mockResolvedValue(attendance) },
    fees: { findByStudent: jest.fn().mockResolvedValue([]) },
    marks: { findByStudent: jest.fn().mockResolvedValue([]) },
    behavior: { findByStudent: jest.fn().mockResolvedValue([]) },
  }) as any;

  test('percentage comes from real records: 16/17 marked = 94%', async () => {
    const records = [
      ...Array.from({ length: 16 }, () => ({ status: 'Present' })),
      { status: 'Absent' },
    ];
    const aggregate = await new StudentService(repo, sourcesWith(records)).student360('tenant-a', 'student-1');
    expect(aggregate?.attendance).toEqual(expect.objectContaining({
      present: 16, absent: 1, late: 0, marked: 17, percentage: 94,
    }));
  });

  test('no attendance records -> percentage null, never invented 100%', async () => {
    const aggregate = await new StudentService(repo, sourcesWith([])).student360('tenant-a', 'student-1');
    expect(aggregate?.attendance.percentage).toBeNull();
    expect(aggregate?.attendance.marked).toBe(0);
    expect(aggregate?.attendance.records).toEqual([]);
  });
});
