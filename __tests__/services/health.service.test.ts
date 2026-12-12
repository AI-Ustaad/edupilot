// HealthService (Top 10 feature #4): CRUD + access scoping.
// Parent must never see another child's records; teacher must never see
// students outside their assigned classes.
import { HealthService } from "@/services/health.service";

const mockAuditLog = jest.fn();

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));

const TENANT = "test-tenant";
const ADMIN = "admin-1";

const student1 = {
  id: "s-1",
  fullName: "Ahmed Shah",
  classGrade: "Class 1",
  section: "A",
  rollNumber: "1",
  bloodGroup: "B+",
  medicalConditions: "Asthma",
  guardianName: "Father Shah",
  guardianPhone: "0300-1111111",
};
const student2 = {
  id: "s-2",
  fullName: "Bilal Khan",
  classGrade: "Class 2",
  section: "A",
  rollNumber: "2",
  bloodGroup: "O-",
  medicalConditions: "",
  guardianName: "Father Khan",
  guardianPhone: "0300-2222222",
};
const student3 = {
  id: "s-3",
  fullName: "Sara Ahmed",
  classGrade: "Class 1",
  section: "B",
  rollNumber: "3",
  bloodGroup: "",
  medicalConditions: "",
  guardianName: "",
  guardianPhone: "",
};

const storedRecordS1 = {
  id: "s-1",
  studentId: "s-1",
  tenantId: TENANT,
  bloodGroup: "B+",
  allergies: ["Peanuts"],
  chronicConditions: ["Asthma"],
  vaccinations: [{ name: "Polio", date: "2024-01-15" }],
  emergencyContacts: [{ name: "Father Shah", relation: "Father", phone: "0300-1111111" }],
  medicalNotes: "Carries inhaler",
  doctor: { name: "Dr. Ayesha", phone: "0300-9999999" },
  updatedBy: ADMIN,
};

describe("HealthService — CRUD", () => {
  let mockHealthRepo: any;
  let mockStudentRepo: any;
  let mockParentsRepo: any;
  let mockStaffRepo: any;
  let service: HealthService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuditLog.mockResolvedValue(undefined);
    mockHealthRepo = {
      findByStudentId: jest.fn().mockResolvedValue(null),
      saveForStudent: jest.fn().mockResolvedValue(undefined),
      listByTenant: jest.fn().mockResolvedValue([]),
      findByStudentIds: jest.fn().mockResolvedValue([]),
      deleteForStudent: jest.fn().mockResolvedValue(undefined),
      findById: jest.fn().mockResolvedValue(null),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    mockStudentRepo = {
      findById: jest.fn(async (id: string) =>
        ({ "s-1": student1, "s-2": student2, "s-3": student3 } as any)[id] ?? null
      ),
      findAll: jest.fn().mockResolvedValue([student1, student2, student3]),
    };
    mockParentsRepo = {
      findById: jest.fn().mockResolvedValue({ id: "parent-1", studentIds: ["s-1"] }),
    };
    mockStaffRepo = {
      findByEmail: jest.fn().mockResolvedValue({
        id: "staff-1",
        academic: { classesAssigned: ["Class 1 - Section A"] },
      }),
    };
    service = new HealthService(mockHealthRepo, mockStudentRepo, mockParentsRepo, mockStaffRepo);
  });

  test("upsertHealth saves one record per student and returns it", async () => {
    mockHealthRepo.findByStudentId.mockResolvedValueOnce(null).mockResolvedValueOnce(storedRecordS1);
    const record = await service.upsertHealth(
      "s-1",
      { bloodGroup: "B+", allergies: ["Peanuts"], chronicConditions: ["Asthma"] },
      TENANT,
      ADMIN
    );
    expect(mockHealthRepo.saveForStudent).toHaveBeenCalledTimes(1);
    const [savedId, savedDoc] = mockHealthRepo.saveForStudent.mock.calls[0];
    expect(savedId).toBe("s-1");
    expect(savedDoc.bloodGroup).toBe("B+");
    expect(savedDoc.allergies).toEqual(["Peanuts"]);
    expect(record.studentId).toBe("s-1");
    expect(record.bloodGroup).toBe("B+");
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "health.upserted", entityId: "s-1" })
    );
  });

  test("upsertHealth throws when the student does not exist and writes nothing", async () => {
    await expect(
      service.upsertHealth("s-404", { bloodGroup: "A+" }, TENANT, ADMIN)
    ).rejects.toThrow("not found");
    expect(mockHealthRepo.saveForStudent).not.toHaveBeenCalled();
  });

  test("upsertHealth rejects an invalid blood group", async () => {
    await expect(
      service.upsertHealth("s-1", { bloodGroup: "ZZ" }, TENANT, ADMIN)
    ).rejects.toThrow();
    expect(mockHealthRepo.saveForStudent).not.toHaveBeenCalled();
  });

  test("getHealth returns the stored record", async () => {
    mockHealthRepo.findByStudentId.mockResolvedValue(storedRecordS1);
    const record = await service.getHealth("s-1", TENANT);
    expect(record?.bloodGroup).toBe("B+");
    expect(record?.allergies).toEqual(["Peanuts"]);
    expect(record?.vaccinations).toEqual([{ name: "Polio", date: "2024-01-15" }]);
    expect(record?.doctor?.name).toBe("Dr. Ayesha");
    expect(record?.seededFromStudent).toBeUndefined();
  });

  test("getHealth seeds from the student file when no record exists yet", async () => {
    const record = await service.getHealth("s-1", TENANT);
    expect(record?.seededFromStudent).toBe(true);
    expect(record?.bloodGroup).toBe("B+");
    expect(record?.chronicConditions).toEqual(["Asthma"]);
    expect(record?.emergencyContacts).toEqual([
      { name: "Father Shah", relation: "Guardian", phone: "0300-1111111" },
    ]);
    expect(mockHealthRepo.saveForStudent).not.toHaveBeenCalled();
  });

  test("getHealth returns null for an unknown student", async () => {
    const record = await service.getHealth("s-404", TENANT);
    expect(record).toBeNull();
  });

  test("deleteHealth removes the record and audits it", async () => {
    mockHealthRepo.findByStudentId.mockResolvedValue(storedRecordS1);
    await service.deleteHealth("s-1", TENANT, ADMIN);
    expect(mockHealthRepo.deleteForStudent).toHaveBeenCalledWith("s-1", TENANT);
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "health.deleted", entityId: "s-1" })
    );
  });

  test("deleteHealth throws when there is no record", async () => {
    await expect(service.deleteHealth("s-2", TENANT, ADMIN)).rejects.toThrow("not found");
    expect(mockHealthRepo.deleteForStudent).not.toHaveBeenCalled();
  });

  test("listDirectory merges every student with their record state", async () => {
    mockHealthRepo.listByTenant.mockResolvedValue([storedRecordS1]);
    const rows = await service.listDirectory(TENANT);
    expect(rows).toHaveLength(3);
    const s1 = rows.find((r) => r.studentId === "s-1")!;
    expect(s1.hasRecord).toBe(true);
    expect(s1.bloodGroup).toBe("B+");
    expect(s1.allergyCount).toBe(1);
    const s2 = rows.find((r) => r.studentId === "s-2")!;
    expect(s2.hasRecord).toBe(false);
    expect(s2.bloodGroup).toBe("O-"); // seeded from the student file
    const s3 = rows.find((r) => r.studentId === "s-3")!;
    expect(s3.bloodGroup).toBeUndefined();
  });
});

describe("HealthService — access scoping", () => {
  let mockHealthRepo: any;
  let mockStudentRepo: any;
  let mockParentsRepo: any;
  let mockStaffRepo: any;
  let service: HealthService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuditLog.mockResolvedValue(undefined);
    mockHealthRepo = {
      findByStudentId: jest.fn(async (id: string) => (id === "s-1" ? storedRecordS1 : null)),
      saveForStudent: jest.fn().mockResolvedValue(undefined),
      listByTenant: jest.fn().mockResolvedValue([]),
      findByStudentIds: jest.fn(async (ids: string[]) =>
        ids.includes("s-1") ? [storedRecordS1] : []
      ),
      deleteForStudent: jest.fn().mockResolvedValue(undefined),
      findById: jest.fn().mockResolvedValue(null),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    mockStudentRepo = {
      findById: jest.fn(async (id: string) =>
        ({ "s-1": student1, "s-2": student2, "s-3": student3 } as any)[id] ?? null
      ),
      findAll: jest.fn().mockResolvedValue([student1, student2, student3]),
    };
    mockParentsRepo = {
      findById: jest.fn().mockResolvedValue({ id: "parent-1", studentIds: ["s-1"] }),
    };
    mockStaffRepo = {
      findByEmail: jest.fn().mockResolvedValue({
        id: "staff-1",
        academic: { classesAssigned: ["Class 1 - Section A"] },
      }),
    };
    service = new HealthService(mockHealthRepo, mockStudentRepo, mockParentsRepo, mockStaffRepo);
  });

  test("parent reads their own child's record", async () => {
    const record = await service.getHealthForParent("parent-1", "s-1", TENANT);
    expect(record?.studentId).toBe("s-1");
    expect(record?.bloodGroup).toBe("B+");
  });

  test("parent CANNOT read another child's record", async () => {
    await expect(service.getHealthForParent("parent-1", "s-2", TENANT)).rejects.toThrow(
      "Access denied"
    );
    await expect(service.getHealthForParent("parent-1", "s-3", TENANT)).rejects.toThrow(
      "Access denied"
    );
  });

  test("parent list returns only their own children", async () => {
    const records = await service.listHealthForParent("parent-1", TENANT);
    expect(records.map((r) => r.studentId)).toEqual(["s-1"]);
  });

  test("parent with no linked children sees nothing", async () => {
    mockParentsRepo.findById.mockResolvedValue({ id: "parent-2", studentIds: [] });
    const records = await service.listHealthForParent("parent-2", TENANT);
    expect(records).toEqual([]);
    await expect(service.getHealthForParent("parent-2", "s-1", TENANT)).rejects.toThrow(
      "Access denied"
    );
  });

  test("teacher list returns only students in their assigned classes, essential fields only", async () => {
    const entries = await service.getHealthForTeacher("teacher@school.edu", TENANT);
    expect(entries.map((e) => e.studentId)).toEqual(["s-1"]);
    const entry = entries[0];
    expect(entry.bloodGroup).toBe("B+");
    expect(entry.allergies).toEqual(["Peanuts"]);
    expect(entry.emergencyContacts).toEqual([
      { name: "Father Shah", relation: "Father", phone: "0300-1111111" },
    ]);
    // Doctor details and medical notes are never exposed to teachers.
    expect(entry).not.toHaveProperty("doctor");
    expect(entry).not.toHaveProperty("medicalNotes");
  });

  test("teacher CANNOT read a student in another class or section", async () => {
    await expect(
      service.getStudentHealthForTeacher("teacher@school.edu", "s-2", TENANT)
    ).rejects.toThrow("Access denied");
    // Same class, different section (teacher has Class 1 - Section A only).
    await expect(
      service.getStudentHealthForTeacher("teacher@school.edu", "s-3", TENANT)
    ).rejects.toThrow("Access denied");
  });

  test("teacher with no staff record or no assigned classes sees nothing", async () => {
    mockStaffRepo.findByEmail.mockResolvedValueOnce(null);
    expect(await service.getHealthForTeacher("ghost@school.edu", TENANT)).toEqual([]);
    mockStaffRepo.findByEmail.mockResolvedValueOnce({ id: "staff-2", academic: { classesAssigned: [] } });
    expect(await service.getHealthForTeacher("unassigned@school.edu", TENANT)).toEqual([]);
  });

  test("canViewHealth: admin sees all, parent own-child only, teacher class-scoped, others denied", async () => {
    expect(await service.canViewHealth("admin", "admin-1", undefined, "s-2", TENANT)).toBe(true);
    expect(await service.canViewHealth("schoolAdmin", "admin-1", undefined, "s-3", TENANT)).toBe(true);
    expect(await service.canViewHealth("parent", "parent-1", undefined, "s-1", TENANT)).toBe(true);
    expect(await service.canViewHealth("parent", "parent-1", undefined, "s-2", TENANT)).toBe(false);
    expect(
      await service.canViewHealth("teacher", "t-1", "teacher@school.edu", "s-1", TENANT)
    ).toBe(true);
    expect(
      await service.canViewHealth("teacher", "t-1", "teacher@school.edu", "s-2", TENANT)
    ).toBe(false);
    expect(
      await service.canViewHealth("teacher", "t-1", undefined, "s-1", TENANT)
    ).toBe(false);
    expect(await service.canViewHealth("student", "s-1", undefined, "s-1", TENANT)).toBe(false);
    expect(await service.canViewHealth("accountant", "a-1", undefined, "s-1", TENANT)).toBe(false);
  });

  test("studentInAssignedClasses: bare class entry matches every section; section entry is exact", () => {
    expect(service.studentInAssignedClasses(student1 as any, ["Class 1"])).toBe(true);
    expect(service.studentInAssignedClasses(student3 as any, ["Class 1"])).toBe(true);
    expect(service.studentInAssignedClasses(student1 as any, ["Class 1 - Section A"])).toBe(true);
    expect(service.studentInAssignedClasses(student3 as any, ["Class 1 - Section A"])).toBe(false);
    expect(service.studentInAssignedClasses(student1 as any, ["Class 2 - Section A"])).toBe(false);
    expect(service.studentInAssignedClasses(student1 as any, [])).toBe(false);
  });
});

// Batch 4 item 3: legacy parent docs (UID in `userId`, different doc
// ID) must resolve in HealthService exactly as in ParentsService,
// tenant-checked. Without this a legacy parent 403s on /parent/health.
describe("HealthService — legacy parent fallback (batch 4 item 3)", () => {
  function serviceWithParents(parentsRepo: any) {
    return new HealthService(
      { findByStudentId: jest.fn(), listByTenant: jest.fn(), findByStudentIds: jest.fn() } as any,
      { findById: jest.fn(), findAll: jest.fn() } as any,
      parentsRepo,
      { findByEmail: jest.fn() } as any
    );
  }

  test("legacy doc resolves via userId fallback for isParentOf/getChildIds/canViewHealth", async () => {
    const parentsRepo = {
      findById: jest.fn().mockResolvedValue(null),
      findByAuthUidOrEmail: jest.fn().mockResolvedValue({
        id: "legacy-doc-9",
        userId: "uid-legacy",
        tenantId: TENANT,
        studentIds: ["s-1"],
      }),
    };
    const service = serviceWithParents(parentsRepo);
    expect(await service.isParentOf("uid-legacy", "s-1", TENANT)).toBe(true);
    expect(await service.isParentOf("uid-legacy", "s-2", TENANT)).toBe(false);
    expect(await service.getChildIds("uid-legacy", TENANT)).toEqual(["s-1"]);
    expect(await service.canViewHealth("parent", "uid-legacy", undefined, "s-1", TENANT)).toBe(true);
  });

  test("cross-tenant legacy doc is rejected", async () => {
    const parentsRepo = {
      findById: jest.fn().mockResolvedValue(null),
      findByAuthUidOrEmail: jest.fn().mockResolvedValue({
        id: "legacy-doc-9",
        userId: "uid-legacy",
        tenantId: "other-tenant",
        studentIds: ["s-1"],
      }),
    };
    const service = serviceWithParents(parentsRepo);
    expect(await service.isParentOf("uid-legacy", "s-1", TENANT)).toBe(false);
    expect(await service.getChildIds("uid-legacy", TENANT)).toEqual([]);
    expect(await service.canViewHealth("parent", "uid-legacy", undefined, "s-1", TENANT)).toBe(false);
  });

  test("schoolId-shaped legacy doc resolves; missing doc stays denied", async () => {
    const parentsRepo = {
      findById: jest.fn().mockResolvedValue(null),
      findByAuthUidOrEmail: jest
        .fn()
        .mockResolvedValueOnce({ id: "legacy-2", userId: "uid-2", schoolId: TENANT, studentIds: ["s-3"] })
        .mockResolvedValueOnce(null),
    };
    const service = serviceWithParents(parentsRepo);
    expect(await service.getChildIds("uid-2", TENANT)).toEqual(["s-3"]);
    expect(await service.isParentOf("uid-nobody", "s-1", TENANT)).toBe(false);
  });
});
