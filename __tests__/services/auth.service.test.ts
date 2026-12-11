// F1-residual — login fallback must never mint "admin" for an unknown user.
// processLogin used to call getOrCreateUser(uid, email, "admin", null) when
// no users/{uid} doc existed: any verified Auth user became an admin, and
// a real parent was then 403'd by parent-login (role !== "parent").
// Now: a parent record provisions role "parent"; anything else provisions
// least-privilege "guest" (zero permissions, /onboarding only). Users WITH
// a users doc are unaffected. Fixture mocks only — no Firestore/Auth.
import { AuthService } from "@/services/auth.service";
import { UserProfileNotFoundError, InvalidTokenError } from "@/lib/auth/auth.errors";

const CONTEXT: any = { requestId: "req-test", ip: "127.0.0.1" };
const UID = "auth-uid-123";
const EMAIL = "test-parent-portal-20261207@gmail.com";
const TENANT = "tenant_ghs_sahiwal";

function sessionUser(overrides: Record<string, any> = {}) {
  return {
    uid: UID,
    email: EMAIL,
    role: "teacher",
    tenantId: TENANT,
    onboardingRequired: false,
    ...overrides,
  };
}

function makeService(overrides: Record<string, any> = {}) {
  const authRepo = {
    verifyIdToken: jest.fn().mockResolvedValue({ uid: UID, email: EMAIL }),
    ...overrides.authRepo,
  };
  const userRepo = {
    findByUidWithFallback: jest.fn(),
    create: jest.fn().mockResolvedValue(UID),
    updateRole: jest.fn().mockResolvedValue(undefined),
    upsertRoleAndTenant: jest.fn().mockResolvedValue(undefined),
    ...overrides.userRepo,
  };
  const claimsService = {
    sync: jest.fn().mockResolvedValue(undefined),
    ...overrides.claimsService,
  };
  const parentsRepo = {
    findByAuthUidOrEmail: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
    ...overrides.parentsRepo,
  };
  const service = new AuthService(
    authRepo as any,
    userRepo as any,
    claimsService as any,
    parentsRepo as any
  );
  return { service, authRepo, userRepo, claimsService, parentsRepo };
}

// A users-doc read that throws UserProfileNotFoundError, then returns the
// given user once the profile has been (mock-)created.
function missingThen(user: any, userRepo: any) {
  userRepo.findByUidWithFallback
    .mockRejectedValueOnce(new UserProfileNotFoundError(UID))
    .mockResolvedValueOnce(user);
}

// Same, for the guest path: processLogin looks the profile up, then
// getOrCreateUser looks it up again before creating it.
function missingTwiceThen(user: any, userRepo: any) {
  userRepo.findByUidWithFallback
    .mockRejectedValueOnce(new UserProfileNotFoundError(UID))
    .mockRejectedValueOnce(new UserProfileNotFoundError(UID))
    .mockResolvedValueOnce(user);
}

describe("AuthService.processLogin — F1-residual fallback", () => {
  it("leaves a user WITH a users doc untouched (no create, no parent lookup)", async () => {
    const { service, userRepo, parentsRepo, claimsService } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockResolvedValue(sessionUser()),
      },
    });

    const res = await service.processLogin("id-token", CONTEXT);

    expect(res.user.role).toBe("teacher");
    expect(res.redirectTo).toBe("/dashboard");
    expect(userRepo.create).not.toHaveBeenCalled();
    expect(parentsRepo.findByAuthUidOrEmail).not.toHaveBeenCalled();
    expect(claimsService.sync).toHaveBeenCalledWith(expect.objectContaining({ uid: UID }), CONTEXT);
  });

  it("provisions role parent (never admin) when a parent record exists — the TEST-parent case", async () => {
    const parentUser = sessionUser({ role: "parent" });
    const { service, userRepo, parentsRepo } = makeService({
      parentsRepo: {
        findByAuthUidOrEmail: jest
          .fn()
          .mockResolvedValue({ id: UID, userId: UID, email: EMAIL, tenantId: TENANT }),
      },
    });
    missingThen(parentUser, userRepo);

    const res = await service.processLogin("id-token", CONTEXT);

    expect(parentsRepo.findByAuthUidOrEmail).toHaveBeenCalledWith(UID, EMAIL);
    // The profile is written as parent, with the parent record's tenant.
    expect(userRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID, email: EMAIL, role: "parent", tenantId: TENANT })
    );
    expect(res.user.role).toBe("parent");
    expect(res.redirectTo).toBe("/parent/dashboard");
  });

  it("provisions a legacy parent found by email under the Auth UID", async () => {
    const parentUser = sessionUser({ role: "parent" });
    const { service, userRepo, parentsRepo } = makeService({
      parentsRepo: {
        findByAuthUidOrEmail: jest.fn().mockResolvedValue({
          id: "legacy-random-doc-id",
          userId: UID,
          email: EMAIL,
          tenantId: TENANT,
        }),
      },
    });
    missingThen(parentUser, userRepo);

    const res = await service.processLogin("id-token", CONTEXT);

    expect(userRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID, role: "parent", tenantId: TENANT })
    );
    expect(res.user.role).toBe("parent");
  });

  it("provisions least-privilege guest (never admin) when no parent record exists", async () => {
    const guestUser = sessionUser({ role: "guest", tenantId: null });
    const { service, userRepo, parentsRepo } = makeService();
    missingTwiceThen(guestUser, userRepo);

    const res = await service.processLogin("id-token", CONTEXT);

    expect(parentsRepo.findByAuthUidOrEmail).toHaveBeenCalledWith(UID, EMAIL);
    expect(userRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID, email: EMAIL, role: "guest", tenantId: null })
    );
    // No created profile ever carries a privileged role.
    for (const call of userRepo.create.mock.calls) {
      expect(["admin", "schoolAdmin", "superAdmin"]).not.toContain(call[0].role);
    }
    expect(res.user.role).toBe("guest");
    expect(res.redirectTo).toBe("/onboarding");
  });

  it("fails closed on a transient users-doc read failure — never provisions on a failed read", async () => {
    const { service, userRepo, parentsRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
      },
    });

    await expect(service.processLogin("id-token", CONTEXT)).rejects.toThrow("Firestore unavailable");
    expect(parentsRepo.findByAuthUidOrEmail).not.toHaveBeenCalled();
    expect(userRepo.create).not.toHaveBeenCalled();
  });

  // Item D (Phase B): an EXISTING wrong profile must self-heal too —
  // provisioning only fired when no users doc existed, so a parent
  // minted as guest (or parent with no tenant) stayed blocked forever.
  it("repairs an existing guest profile from the authoritative parent record", async () => {
    const guestUser = sessionUser({ role: "guest", tenantId: null });
    const parentUser = sessionUser({ role: "parent" });
    const { service, userRepo, parentsRepo } = makeService({
      parentsRepo: {
        findByAuthUidOrEmail: jest.fn().mockResolvedValue({
          id: "legacy-random-doc-id",
          email: EMAIL,
          tenantId: TENANT,
          studentIds: ["student-1"],
        }),
      },
    });
    userRepo.findByUidWithFallback
      .mockResolvedValueOnce(guestUser)
      .mockResolvedValueOnce(parentUser);

    const res = await service.processLogin("id-token", CONTEXT);

    expect(userRepo.upsertRoleAndTenant).toHaveBeenCalledWith(UID, "parent", TENANT);
    // Legacy parent doc (matched by email only) gets the UID stamped so
    // UID-keyed parent reads find it.
    expect(parentsRepo.update).toHaveBeenCalledWith(
      "legacy-random-doc-id",
      { userId: UID },
      TENANT
    );
    expect(res.user.role).toBe("parent");
    expect(res.redirectTo).toBe("/parent/dashboard");
  });

  it("repairs a parent profile with a missing tenantId", async () => {
    const brokenParent = sessionUser({ role: "parent", tenantId: null });
    const parentUser = sessionUser({ role: "parent" });
    const { service, userRepo } = makeService({
      parentsRepo: {
        findByAuthUidOrEmail: jest
          .fn()
          .mockResolvedValue({ id: UID, userId: UID, email: EMAIL, tenantId: TENANT }),
      },
    });
    userRepo.findByUidWithFallback
      .mockResolvedValueOnce(brokenParent)
      .mockResolvedValueOnce(parentUser);

    const res = await service.processLogin("id-token", CONTEXT);

    expect(userRepo.upsertRoleAndTenant).toHaveBeenCalledWith(UID, "parent", TENANT);
    expect(res.user.tenantId).toBe(TENANT);
  });

  it("never re-roles a staff profile that shares an email with a parent record", async () => {
    const { service, userRepo, parentsRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockResolvedValue(sessionUser({ role: "admin" })),
      },
      parentsRepo: {
        findByAuthUidOrEmail: jest
          .fn()
          .mockResolvedValue({ id: UID, email: EMAIL, tenantId: TENANT }),
      },
    });

    const res = await service.processLogin("id-token", CONTEXT);

    expect(res.user.role).toBe("admin");
    expect(userRepo.upsertRoleAndTenant).not.toHaveBeenCalled();
    expect(parentsRepo.findByAuthUidOrEmail).not.toHaveBeenCalled();
  });

  it("still rejects an invalid token with InvalidTokenError", async () => {
    const { service } = makeService({
      authRepo: { verifyIdToken: jest.fn().mockRejectedValue(new Error("bad token")) },
    });

    await expect(service.processLogin("bad-token", CONTEXT)).rejects.toBeInstanceOf(InvalidTokenError);
  });
});

describe("AuthService.getOrCreateUser — privileged-role guard", () => {
  it("refuses to auto-provision admin / schoolAdmin / superAdmin", async () => {
    const { service, userRepo } = makeService();
    for (const role of ["admin", "schoolAdmin", "superAdmin"] as const) {
      await expect(service.getOrCreateUser(UID, EMAIL, role, null)).rejects.toThrow(
        /Refusing to auto-provision privileged role/
      );
    }
    expect(userRepo.create).not.toHaveBeenCalled();
  });

  it("still provisions guest for the users/init flow", async () => {
    const guestUser = sessionUser({ role: "guest", tenantId: null });
    const { service, userRepo } = makeService();
    missingThen(guestUser, userRepo);

    const { user, created } = await service.getOrCreateUser(UID, EMAIL, "guest", null);

    expect(created).toBe(true);
    expect(user.role).toBe("guest");
  });
});

describe("AuthService.ensureSchoolAdminProfile — onboarding promotion", () => {
  it("promotes an existing guest profile to admin for the new tenant", async () => {
    const { service, userRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest
          .fn()
          .mockResolvedValue(sessionUser({ role: "guest", tenantId: null })),
      },
    });

    await service.ensureSchoolAdminProfile(UID, EMAIL, TENANT);

    expect(userRepo.upsertRoleAndTenant).toHaveBeenCalledWith(UID, "admin", TENANT);
    expect(userRepo.create).not.toHaveBeenCalled();
  });

  it("is a no-op when the profile is already admin for this tenant", async () => {
    const { service, userRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockResolvedValue(sessionUser({ role: "admin" })),
      },
    });

    await service.ensureSchoolAdminProfile(UID, EMAIL, TENANT);

    expect(userRepo.upsertRoleAndTenant).not.toHaveBeenCalled();
    expect(userRepo.create).not.toHaveBeenCalled();
  });

  it("promotes via merge-set when the profile still points at another tenant (no 500)", async () => {
    const { service, userRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockResolvedValue(
          sessionUser({ role: "teacher", tenantId: "tenant_other_school" })
        ),
      },
    });

    await service.ensureSchoolAdminProfile(UID, EMAIL, TENANT);

    expect(userRepo.upsertRoleAndTenant).toHaveBeenCalledWith(UID, "admin", TENANT);
  });

  it("creates the profile when none exists (e.g. session-cookie-only sign-in)", async () => {
    const { service, userRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockRejectedValue(new UserProfileNotFoundError(UID)),
      },
    });

    await service.ensureSchoolAdminProfile(UID, EMAIL, TENANT);

    expect(userRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID, email: EMAIL, role: "admin", tenantId: TENANT })
    );
    expect(userRepo.upsertRoleAndTenant).not.toHaveBeenCalled();
  });

  it("fails closed on a transient read failure instead of overwriting a real profile", async () => {
    const { service, userRepo } = makeService({
      userRepo: {
        findByUidWithFallback: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
      },
    });

    await expect(service.ensureSchoolAdminProfile(UID, EMAIL, TENANT)).rejects.toThrow(
      "Firestore unavailable"
    );
    expect(userRepo.create).not.toHaveBeenCalled();
  });
});
