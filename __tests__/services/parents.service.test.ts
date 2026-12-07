// Parent Portal (feature #1, Dec 2026) — ParentsService tests.
// Covers the linking fix (persist under the Auth UID via setWithId, with a
// save() fallback), student linking for the school-side chat thread, and
// Auth revocation on delete (best-effort: a throwing deleteUser must not
// fail the Firestore delete).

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

const TENANT = "tenant-test";

function mockParentRepo(overrides: Record<string, any> = {}) {
  return {
    findById: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue({ id: "random-doc-id" }),
    setWithId: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function mockStudentRepo(overrides: Record<string, any> = {}) {
  return {
    findById: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
    batchFindByIds: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function mockAuthService(overrides: Record<string, any> = {}) {
  return {
    deleteUser: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const dto = {
  email: "parent@test.local",
  fullName: "Test Parent",
  phone: "03001234567",
  studentIds: ["student-1", "student-2"],
};

describe("ParentsService.createParent — linking fix", () => {
  it("persists under the Auth UID when userId is supplied", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const service = new ParentsService(repo as any, students as any, mockAuthService() as any);

    const id = await service.createParent({ ...dto, userId: "auth-uid-123" }, TENANT, "admin-uid");

    expect(id).toBe("auth-uid-123");
    expect(repo.setWithId).toHaveBeenCalledWith(
      "auth-uid-123",
      expect.objectContaining({ userId: "auth-uid-123" }),
      TENANT
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(students.update).toHaveBeenCalledWith("student-1", { parentId: "auth-uid-123" }, TENANT);
    expect(students.update).toHaveBeenCalledWith("student-2", { parentId: "auth-uid-123" }, TENANT);
  });

  it("falls back to save() when no userId is supplied", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const service = new ParentsService(repo as any, students as any, mockAuthService() as any);

    const id = await service.createParent(dto, TENANT, "admin-uid");

    expect(id).toBe("random-doc-id");
    expect(repo.setWithId).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalled();
  });
});

describe("ParentsService.deleteParent — Auth revocation", () => {
  it("revokes the Auth login using the parent's stored userId and unlinks students", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue({
        id: "parent-1",
        userId: "auth-uid-123",
        studentIds: ["student-1"],
      }),
    });
    const students = mockStudentRepo({
      findById: jest.fn().mockResolvedValue({ id: "student-1", parentId: "auth-uid-123" }),
    });
    const auth = mockAuthService();
    const service = new ParentsService(repo as any, students as any, auth as any);

    await service.deleteParent("parent-1", TENANT, "admin-uid");

    expect(auth.deleteUser).toHaveBeenCalledWith("auth-uid-123");
    expect(repo.delete).toHaveBeenCalledWith("parent-1", TENANT);
    expect(students.update).toHaveBeenCalledWith("student-1", { parentId: null }, TENANT);
  });

  it("still deletes the Firestore doc when Auth revocation throws", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue({
        id: "parent-1",
        userId: "auth-uid-123",
        studentIds: [],
      }),
    });
    const auth = mockAuthService({
      deleteUser: jest.fn().mockRejectedValue(new Error("auth/user-not-found")),
    });
    const service = new ParentsService(repo as any, mockStudentRepo() as any, auth as any);

    await expect(service.deleteParent("parent-1", TENANT, "admin-uid")).resolves.toBeUndefined();
    expect(repo.delete).toHaveBeenCalledWith("parent-1", TENANT);
  });
});
