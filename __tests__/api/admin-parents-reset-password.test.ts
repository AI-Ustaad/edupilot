// Item 9 — POST /api/v1/admin/parents/[id]/reset-password tests.
// The Parents Directory had no reset/set-password action for an existing
// portal account (only delete), so a parent who lost their password
// could not be let back in. The route is gated on parents.update
// (admin-only, same level as parents.create / parents.delete), validates
// the admin-entered password (min 6, matching the create form), and
// never returns the password. Tenant isolation + audit live in
// ParentsService.resetParentPassword (see parents.service.test.ts).
import { Request } from "node-fetch";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn().mockResolvedValue(undefined) }));

describe("POST /api/v1/admin/parents/[id]/reset-password (item 9)", () => {
  const NEW_PASSWORD = "NewSecret123!";

  const loadRoute = () => {
    jest.resetModules();

    const resetParentPasswordMock = jest.fn().mockResolvedValue(undefined);
    jest.doMock("@/services/parents.service", () => ({
      ParentsService: jest.fn(function () {
        this.resetParentPassword = resetParentPasswordMock;
        return this;
      }),
    }));

    const { POST } = require("@/app/api/v1/admin/parents/[id]/reset-password/route");
    const { getSessionUser } = require("@/lib/auth/auth-server");
    const { AppError } = require("@/errors/AppError");
    return { POST, resetParentPasswordMock, getSessionUser, AppError };
  };

  const adminSession = {
    uid: "admin1",
    email: "admin@school.test",
    role: "admin",
    tenantId: "tenant_A",
  };

  const postBody = (body: Record<string, unknown>, parentId = "parent-1") =>
    new Request(
      `http://localhost/api/v1/admin/parents/${parentId}/reset-password`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("resets the password for an admin and never returns it (200)", async () => {
    const { POST, resetParentPasswordMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody({ password: NEW_PASSWORD }) as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(resetParentPasswordMock).toHaveBeenCalledWith(
      "parent-1",
      NEW_PASSWORD,
      "tenant_A",
      "admin1"
    );
    expect(JSON.stringify(json)).not.toContain(NEW_PASSWORD);
  });

  it("returns 401 when unauthenticated", async () => {
    const { POST, resetParentPasswordMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(null);

    const res = await POST(postBody({ password: NEW_PASSWORD }) as any);

    expect(res.status).toBe(401);
    expect(resetParentPasswordMock).not.toHaveBeenCalled();
  });

  it.each(["teacher", "parent", "student", "accountant"])(
    "returns 403 for a non-admin (%s) and never calls the service",
    async (role) => {
      const { POST, resetParentPasswordMock, getSessionUser } = loadRoute();
      getSessionUser.mockResolvedValue({
        uid: `${role}1`,
        email: `${role}@school.test`,
        role,
        tenantId: "tenant_A",
      });

      const res = await POST(postBody({ password: NEW_PASSWORD }) as any);
      const json = await res.json();

      expect(res.status).toBe(403);
      expect(json.success).toBe(false);
      expect(resetParentPasswordMock).not.toHaveBeenCalled();
    }
  );

  it("returns 400 for a password shorter than 6 characters", async () => {
    const { POST, resetParentPasswordMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody({ password: "short" }) as any);

    expect(res.status).toBe(400);
    expect(resetParentPasswordMock).not.toHaveBeenCalled();
  });

  it("surfaces the service tenant-isolation 404 without leaking the password", async () => {
    const { POST, resetParentPasswordMock, getSessionUser, AppError } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    resetParentPasswordMock.mockRejectedValue(
      new AppError("Parent portal account not found.", 404, "PARENT_NOT_FOUND")
    );

    const res = await POST(postBody({ password: NEW_PASSWORD }) as any);
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(json.success).toBe(false);
    expect(JSON.stringify(json)).not.toContain(NEW_PASSWORD);
  });
});
