// Batch 3 item 3 — ParentsService.getOwnProfile.
// No parent profile/settings surface existed. The profile must come
// from the authoritative parent document resolved by session UID
// (incl. the legacy userId fallback), carry only the parent's own
// fields + linked children, and never cross tenants.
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

function makeService(parentDoc: any, students: any[] = [], legacyDoc: any = null) {
  const repo = {
    findById: jest.fn().mockResolvedValue(parentDoc),
    findByAuthUidOrEmail: jest.fn().mockResolvedValue(legacyDoc),
  };
  const studentRepo = {
    batchFindByIds: jest.fn().mockResolvedValue(students),
    findById: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ParentsService(repo as any, studentRepo as any, {} as any);
  return { service, repo, studentRepo };
}

const parentDoc = {
  id: "parent-uid-1",
  userId: "parent-uid-1",
  name: "Test Parent",
  email: "parent@test.local",
  phone: "03001234567",
  studentIds: ["student-2", "student-1"],
  tenantId: TENANT,
};

const students = [
  { id: "student-1", fullName: "Child One", classGrade: "1", section: "Section A", rollNumber: 1, tenantId: TENANT },
  { id: "student-2", fullName: "Child Two", classGrade: "Class 3", section: "B", rollNumber: "7", tenantId: TENANT },
];

describe("ParentsService.getOwnProfile (batch 3 item 3)", () => {
  it("returns own fields and linked children in link order, shaped", async () => {
    const { service, studentRepo } = makeService(parentDoc, students);

    const profile = await service.getOwnProfile("parent-uid-1", TENANT);

    expect(studentRepo.batchFindByIds).toHaveBeenCalledWith(TENANT, ["student-2", "student-1"]);
    expect(profile).toEqual({
      name: "Test Parent",
      email: "parent@test.local",
      phone: "03001234567",
      children: [
        { id: "student-2", fullName: "Child Two", classGrade: "Class 3", section: "B", rollNumber: "7" },
        { id: "student-1", fullName: "Child One", classGrade: "Class 1", section: "A", rollNumber: 1 },
      ],
    });
  });

  it("resolves a legacy parent doc via the userId fallback", async () => {
    const legacy = { ...parentDoc, id: "legacy-random-id" };
    const { service } = makeService(null, students, legacy);

    const profile = await service.getOwnProfile("parent-uid-1", TENANT);

    expect(profile?.name).toBe("Test Parent");
    expect(profile?.children).toHaveLength(2);
  });

  it("denies a cross-tenant profile (doc stamped for another tenant)", async () => {
    const { service, studentRepo } = makeService(
      { ...parentDoc, tenantId: "tenant_B" },
      students
    );

    await expect(service.getOwnProfile("parent-uid-1", TENANT)).resolves.toBeNull();
    expect(studentRepo.batchFindByIds).not.toHaveBeenCalled();
  });

  it("denies a legacy cross-tenant doc found via the fallback", async () => {
    const legacy = { ...parentDoc, id: "legacy-random-id", tenantId: "tenant_B" };
    const { service } = makeService(null, students, legacy);

    await expect(service.getOwnProfile("parent-uid-1", TENANT)).resolves.toBeNull();
  });

  it("returns null when no parent document exists for the session UID", async () => {
    const { service } = makeService(null, [], null);
    await expect(service.getOwnProfile("nobody", TENANT)).resolves.toBeNull();
  });

  it("excludes deleted linked students and tolerates missing contact fields", async () => {
    const doc = { ...parentDoc, email: undefined, phone: undefined, studentIds: ["student-1", "student-9"] };
    const { service } = makeService(doc, [
      { ...students[0], deleted: true },
    ]);

    const profile = await service.getOwnProfile("parent-uid-1", TENANT);

    expect(profile).toEqual({
      name: "Test Parent",
      email: null,
      phone: null,
      children: [],
    });
  });
});
