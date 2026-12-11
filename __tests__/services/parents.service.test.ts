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
    findByAuthUidOrEmail: jest.fn().mockResolvedValue(null),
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

// F1 (P0) — Parent account creation FAILS in production (9 Dec 2026):
// POST /api/v1/admin/parents created the Firebase Auth user FIRST and then
// wrote the parent document with no cleanup. Any failure after the Auth
// call left an orphaned Auth user (no parents doc, no users doc), and the
// retry then failed deterministically at createUser with
// auth/email-already-exists — the same generic "Failed to create parent."
// toast both times. The old flow also never wrote the users/{uid} profile,
// so even a "successful" creation left a parent who could never log in:
// first parent-login minted them as "admin" (processLogin fallback) and
// parent-login then 403'd them (role !== "parent").
//
// createParentAccount fixes all three: it writes the users profile, it
// rolls the Auth user + parent doc back when a later step fails, and it
// ADOPTS an orphaned Auth user on retry instead of failing the retry.

describe("ParentsService.createParentAccount — atomic creation [F1]", () => {
  const accountDto = {
    email: "apple5.sgd@gmail.com",
    password: "Password123!",
    fullName: "TEST Parent Apple5 8 Dec",
    phone: "03001234567",
    studentIds: ["student-ahmed-shah"],
  };

  function mockAccountAuthService(overrides: Record<string, any> = {}) {
    return {
      createUser: jest.fn().mockResolvedValue({ uid: "new-auth-uid" }),
      setCustomUserClaims: jest.fn().mockResolvedValue(undefined),
      getUserByEmail: jest.fn().mockResolvedValue({ uid: "orphan-uid" }),
      deleteUser: jest.fn().mockResolvedValue(undefined),
      createUserProfile: jest.fn().mockResolvedValue(undefined),
      findUserProfile: jest.fn().mockResolvedValue(null),
      ...overrides,
    };
  }

  it("creates the Auth user, parent doc and users profile for a new parent", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const auth = mockAccountAuthService();
    const service = new ParentsService(repo as any, students as any, auth as any);

    const uid = await service.createParentAccount(accountDto, TENANT, "admin-uid");

    expect(uid).toBe("new-auth-uid");
    expect(auth.createUser).toHaveBeenCalledWith(
      "apple5.sgd@gmail.com",
      "Password123!",
      { role: "parent", tenantId: TENANT }
    );
    expect(repo.setWithId).toHaveBeenCalledWith(
      "new-auth-uid",
      expect.objectContaining({ userId: "new-auth-uid" }),
      TENANT
    );
    expect(students.update).toHaveBeenCalledWith(
      "student-ahmed-shah",
      { parentId: "new-auth-uid" },
      TENANT
    );
    // F1: the users/{uid} profile (role parent) is written, so the parent
    // can actually sign in afterwards and shows up in /admin/users.
    expect(auth.createUserProfile).toHaveBeenCalledWith(
      "new-auth-uid",
      "apple5.sgd@gmail.com",
      "parent",
      TENANT
    );
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it("rolls back the Auth user and parent doc when the parent-doc write fails", async () => {
    const repo = mockParentRepo({
      setWithId: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
    });
    const students = mockStudentRepo();
    const auth = mockAccountAuthService();
    const service = new ParentsService(repo as any, students as any, auth as any);

    await expect(
      service.createParentAccount(accountDto, TENANT, "admin-uid")
    ).rejects.toThrow("Firestore unavailable");

    // F1: no orphan Auth user is left behind — the failed attempt must not
    // poison a retry with the same email.
    expect(auth.deleteUser).toHaveBeenCalledWith("new-auth-uid");
    expect(repo.delete).toHaveBeenCalledWith("new-auth-uid", TENANT);
  });

  it("adopts an orphaned Auth user on retry instead of failing with email-already-exists", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const auth = mockAccountAuthService({
      createUser: jest.fn().mockRejectedValue({
        code: "auth/email-already-exists",
        message: "The email address is already in use by another account.",
      }),
    });
    const service = new ParentsService(repo as any, students as any, auth as any);

    const uid = await service.createParentAccount(accountDto, TENANT, "admin-uid");

    expect(uid).toBe("orphan-uid");
    expect(auth.getUserByEmail).toHaveBeenCalledWith("apple5.sgd@gmail.com");
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith("orphan-uid", {
      role: "parent",
      tenantId: TENANT,
    });
    expect(repo.setWithId).toHaveBeenCalledWith(
      "orphan-uid",
      expect.objectContaining({ userId: "orphan-uid" }),
      TENANT
    );
    expect(auth.createUserProfile).toHaveBeenCalledWith(
      "orphan-uid",
      "apple5.sgd@gmail.com",
      "parent",
      TENANT
    );
    // The adopted login pre-existed: it must never be deleted by this flow.
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the email already belongs to a real parent", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue({
        id: "orphan-uid",
        userId: "orphan-uid",
        name: "Existing Parent",
        email: "apple5.sgd@gmail.com",
        studentIds: ["student-ahmed-shah"],
      }),
    });
    const students = mockStudentRepo();
    const auth = mockAccountAuthService({
      createUser: jest.fn().mockRejectedValue({
        code: "auth/email-already-exists",
        message: "The email address is already in use by another account.",
      }),
    });
    const service = new ParentsService(repo as any, students as any, auth as any);

    const err = await service
      .createParentAccount(accountDto, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(409);
    expect(err.message).toMatch(/already exists/);
    expect(repo.setWithId).not.toHaveBeenCalled();
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
    expect(auth.createUserProfile).not.toHaveBeenCalled();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the email belongs to a non-parent account", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const auth = mockAccountAuthService({
      createUser: jest.fn().mockRejectedValue({
        code: "auth/email-already-exists",
        message: "The email address is already in use by another account.",
      }),
      findUserProfile: jest.fn().mockResolvedValue({
        uid: "orphan-uid",
        email: "apple5.sgd@gmail.com",
        role: "teacher",
        tenantId: TENANT,
      }),
    });
    const service = new ParentsService(repo as any, students as any, auth as any);

    const err = await service
      .createParentAccount(accountDto, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(409);
    expect(err.message).toMatch(/another account/);
    expect(repo.setWithId).not.toHaveBeenCalled();
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it("never deletes a pre-existing Auth user when an adopted retry fails later", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const auth = mockAccountAuthService({
      createUser: jest.fn().mockRejectedValue({
        code: "auth/email-already-exists",
        message: "The email address is already in use by another account.",
      }),
      createUserProfile: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
    });
    const service = new ParentsService(repo as any, students as any, auth as any);

    await expect(
      service.createParentAccount(accountDto, TENANT, "admin-uid")
    ).rejects.toThrow("Firestore unavailable");

    // The just-written parent doc is cleaned up, but the pre-existing
    // login is left alone — deleting it would destroy someone's account.
    expect(repo.delete).toHaveBeenCalledWith("orphan-uid", TENANT);
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it("maps a disabled email/password provider to a clear 400", async () => {
    const repo = mockParentRepo();
    const students = mockStudentRepo();
    const auth = mockAccountAuthService({
      createUser: jest.fn().mockRejectedValue({
        code: "auth/operation-not-allowed",
        message: "The given sign-in provider is disabled for this Firebase project.",
      }),
    });
    const service = new ParentsService(repo as any, students as any, auth as any);

    const err = await service
      .createParentAccount(accountDto, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(400);
    expect(err.message).toMatch(/Email\/Password provider/);
    expect(repo.setWithId).not.toHaveBeenCalled();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });
});

// Item 9 — admin parent password reset. The directory could create/delete
// portal accounts but never reset an existing one's password, so a parent
// who lost theirs could not be let back in. resetParentPassword updates
// the Firebase Auth credential in place, only for a parent document in
// the admin's own tenant, and audits the event without the password.
describe("ParentsService.resetParentPassword — admin reset [item 9]", () => {
  const NEW_PASSWORD = "NewSecret123!";

  function mockResetAuth(overrides: Record<string, any> = {}) {
    return {
      updateUserPassword: jest.fn().mockResolvedValue(undefined),
      revokeRefreshTokens: jest.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  function mockAudit() {
    return { log: jest.fn().mockResolvedValue(undefined) };
  }

  const ownTenantParent = {
    id: "parent-1",
    userId: "auth-uid-123",
    name: "Test Parent",
    email: "parent@test.local",
    studentIds: ["student-1"],
    tenantId: TENANT,
  };

  it("resets the Auth credential, revokes sessions, and audits without the password", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue(ownTenantParent),
    });
    const auth = mockResetAuth();
    const audit = mockAudit();
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      auth as any,
      audit as any
    );

    await service.resetParentPassword("parent-1", NEW_PASSWORD, TENANT, "admin-uid");

    expect(auth.updateUserPassword).toHaveBeenCalledWith("auth-uid-123", NEW_PASSWORD);
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith("auth-uid-123");
    expect(audit.log).toHaveBeenCalledTimes(1);
    const entry = audit.log.mock.calls[0][0];
    expect(entry).toMatchObject({
      action: "parent.password_reset",
      userId: "admin-uid",
      tenantId: TENANT,
      entityId: "parent-1",
      entityType: "parent",
    });
    // The password must never reach the audit log (or any stored record).
    expect(JSON.stringify(entry)).not.toContain(NEW_PASSWORD);
  });

  it("cannot reset another tenant's parent (404, Auth untouched, no audit)", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue({
        ...ownTenantParent,
        tenantId: "tenant-other-school",
      }),
    });
    const auth = mockResetAuth();
    const audit = mockAudit();
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      auth as any,
      audit as any
    );

    const err = await service
      .resetParentPassword("parent-1", NEW_PASSWORD, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(404);
    expect(auth.updateUserPassword).not.toHaveBeenCalled();
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("returns 404 for a parent that does not exist in the tenant", async () => {
    const repo = mockParentRepo({ findById: jest.fn().mockResolvedValue(null) });
    const auth = mockResetAuth();
    const audit = mockAudit();
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      auth as any,
      audit as any
    );

    const err = await service
      .resetParentPassword("missing-parent", NEW_PASSWORD, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(404);
    expect(auth.updateUserPassword).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("reports a missing Auth login honestly (404, no audit, nothing changed)", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue(ownTenantParent),
    });
    const auth = mockResetAuth({
      updateUserPassword: jest
        .fn()
        .mockRejectedValue({ code: "auth/user-not-found" }),
    });
    const audit = mockAudit();
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      auth as any,
      audit as any
    );

    const err = await service
      .resetParentPassword("parent-1", NEW_PASSWORD, TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(404);
    expect(err.code).toBe("PARENT_AUTH_USER_NOT_FOUND");
    expect(err.message).toMatch(/no login account/);
    expect(err.message).not.toContain(NEW_PASSWORD);
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("rejects a password shorter than 6 characters before touching Auth", async () => {
    const repo = mockParentRepo({
      findById: jest.fn().mockResolvedValue(ownTenantParent),
    });
    const auth = mockResetAuth();
    const audit = mockAudit();
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      auth as any,
      audit as any
    );

    const err = await service
      .resetParentPassword("parent-1", "short", TENANT, "admin-uid")
      .catch((e: any) => e);

    expect(err.statusCode).toBe(400);
    expect(repo.findById).not.toHaveBeenCalled();
    expect(auth.updateUserPassword).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});

// Item D (Phase B): legacy parent documents carry the Auth UID in
// `userId` under a different doc ID. UID-keyed reads must still resolve
// them (tenant-checked), or the parent dashboard shows no children.
describe("ParentsService — legacy parent doc resolution (Item D)", () => {
  const legacyDoc = {
    id: "legacy-random-doc-id",
    userId: "auth-uid-123",
    email: "parent@test.local",
    tenantId: TENANT,
    studentIds: ["student-1"],
  };

  it("getChildren resolves a legacy doc by userId and returns linked children", async () => {
    const repo = mockParentRepo({
      findByAuthUidOrEmail: jest.fn().mockResolvedValue(legacyDoc),
    });
    const students = mockStudentRepo({
      batchFindByIds: jest.fn().mockResolvedValue([{ id: "student-1", name: "Child One" }]),
    });
    const service = new ParentsService(repo as any, students as any, mockAuthService() as any);

    const children = await service.getChildren("auth-uid-123", TENANT);

    expect(repo.findByAuthUidOrEmail).toHaveBeenCalledWith("auth-uid-123");
    expect(students.batchFindByIds).toHaveBeenCalledWith(TENANT, ["student-1"]);
    expect(children).toEqual([{ id: "student-1", name: "Child One" }]);
    expect(await service.getChildIds("auth-uid-123", TENANT)).toEqual(["student-1"]);
    expect(await service.isParentOf("auth-uid-123", "student-1", TENANT)).toBe(true);
    expect(await service.isParentOf("auth-uid-123", "student-9", TENANT)).toBe(false);
  });

  it("never resolves another tenant's parent record", async () => {
    const repo = mockParentRepo({
      findByAuthUidOrEmail: jest
        .fn()
        .mockResolvedValue({ ...legacyDoc, tenantId: "other-tenant" }),
    });
    const service = new ParentsService(
      repo as any,
      mockStudentRepo() as any,
      mockAuthService() as any
    );

    expect(await service.getChildren("auth-uid-123", TENANT)).toEqual([]);
    expect(await service.getChildIds("auth-uid-123", TENANT)).toEqual([]);
    expect(await service.isParentOf("auth-uid-123", "student-1", TENANT)).toBe(false);
  });
});
