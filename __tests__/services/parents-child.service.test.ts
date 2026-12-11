// Batch 3 item 4 — ParentsService.getOwnChild.
// The dashboard child card led nowhere. A parent may open ONLY their
// own linked child: another family's child, a cross-tenant student,
// and missing/deleted records all return null (route: plain 404, no
// existence leak).
import { ParentsService } from "@/services/parents.service";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn().mockResolvedValue(undefined) }));

const TENANT = "tenant_A";

const parentDoc = {
  id: "parent-uid-1",
  userId: "parent-uid-1",
  name: "Test Parent",
  studentIds: ["student-1"],
  tenantId: TENANT,
};

const studentDoc = {
  id: "student-1",
  fullName: "Child One",
  classGrade: "1",
  section: "Section A",
  rollNumber: 1,
  guardianName: "Test Parent",
  guardianRelation: "Father",
  guardianPhone: "03001234567",
  guardianEmail: "parent@test.local",
  emergencyContactPhone: "03007654321",
  tenantId: TENANT,
};

function makeService({
  parent = parentDoc as any,
  legacy = null as any,
  student = studentDoc as any,
} = {}) {
  const repo = {
    findById: jest.fn().mockResolvedValue(parent),
    findByAuthUidOrEmail: jest.fn().mockResolvedValue(legacy),
  };
  const studentRepo = {
    findById: jest.fn().mockResolvedValue(student),
    batchFindByIds: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ParentsService(repo as any, studentRepo as any, {} as any);
  return { service, repo, studentRepo };
}

describe("ParentsService.getOwnChild (batch 3 item 4)", () => {
  it("returns the linked child's shaped profile incl. guardian/emergency", async () => {
    const { service, studentRepo } = makeService();

    const child = await service.getOwnChild("parent-uid-1", "student-1", TENANT);

    expect(studentRepo.findById).toHaveBeenCalledWith("student-1", TENANT);
    expect(child).toEqual({
      id: "student-1",
      fullName: "Child One",
      classGrade: "Class 1",
      section: "A",
      rollNumber: 1,
      guardian: {
        name: "Test Parent",
        relation: "Father",
        phone: "03001234567",
        email: "parent@test.local",
      },
      emergencyContactPhone: "03007654321",
    });
  });

  it("denies another family's child without even reading the student", async () => {
    const { service, studentRepo } = makeService();

    await expect(
      service.getOwnChild("parent-uid-1", "student-999", TENANT)
    ).resolves.toBeNull();
    expect(studentRepo.findById).not.toHaveBeenCalled();
  });

  it("denies when the parent doc belongs to another tenant", async () => {
    const { service, studentRepo } = makeService({
      parent: { ...parentDoc, tenantId: "tenant_B" },
    });

    await expect(
      service.getOwnChild("parent-uid-1", "student-1", TENANT)
    ).resolves.toBeNull();
    expect(studentRepo.findById).not.toHaveBeenCalled();
  });

  it("denies a linked student stamped for another tenant", async () => {
    const { service } = makeService({
      student: { ...studentDoc, tenantId: "tenant_B" },
    });

    await expect(
      service.getOwnChild("parent-uid-1", "student-1", TENANT)
    ).resolves.toBeNull();
  });

  it("resolves a legacy parent doc via the userId fallback", async () => {
    const { service } = makeService({
      parent: null,
      legacy: { ...parentDoc, id: "legacy-random-id" },
    });

    const child = await service.getOwnChild("parent-uid-1", "student-1", TENANT);
    expect(child?.fullName).toBe("Child One");
  });

  it("returns null for a missing or deleted linked student", async () => {
    const missing = makeService({ student: null });
    await expect(
      missing.service.getOwnChild("parent-uid-1", "student-1", TENANT)
    ).resolves.toBeNull();

    const deleted = makeService({ student: { ...studentDoc, deleted: true } });
    await expect(
      deleted.service.getOwnChild("parent-uid-1", "student-1", TENANT)
    ).resolves.toBeNull();
  });

  it("returns null when no parent document exists / empty student id", async () => {
    const { service } = makeService({ parent: null, legacy: null });
    await expect(service.getOwnChild("nobody", "student-1", TENANT)).resolves.toBeNull();
    await expect(service.getOwnChild("parent-uid-1", "", TENANT)).resolves.toBeNull();
  });

  it("shapes missing guardian fields as null, never invented", async () => {
    const { service } = makeService({
      student: {
        id: "student-1",
        fullName: "Child One",
        classGrade: "2",
        section: "Blue",
        tenantId: TENANT,
      },
    });

    const child = await service.getOwnChild("parent-uid-1", "student-1", TENANT);
    expect(child).toEqual({
      id: "student-1",
      fullName: "Child One",
      classGrade: "Class 2",
      section: "Blue",
      rollNumber: null,
      guardian: { name: null, relation: null, phone: null, email: null },
      emergencyContactPhone: null,
    });
  });
});
