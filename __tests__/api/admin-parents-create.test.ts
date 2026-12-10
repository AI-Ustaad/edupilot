// F1 (P0) — POST /api/v1/admin/parents regression tests.
// The route delegates account creation to ParentsService.createParentAccount
// (atomic: Auth user + parent doc + users profile, with rollback and
// orphan-adoption). These tests pin the route contract: an admin creating a
// parent linked to an enrolled student gets 200, auth/permission/validation
// gates still hold, and a service-level conflict (e.g. email already a
// parent) surfaces as a 409 with a usable message instead of the old
// generic "Failed to create parent." toast with no reason.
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

describe("POST /api/v1/admin/parents (F1)", () => {
  const loadRoute = () => {
    jest.resetModules();

    const createParentAccountMock = jest.fn().mockResolvedValue("new-auth-uid");
    jest.doMock("@/services/parents.service", () => ({
      ParentsService: jest.fn(function () {
        this.createParentAccount = createParentAccountMock;
        this.paginate = jest.fn().mockResolvedValue({ data: [], total: 0 });
        return this;
      }),
    }));

    const { POST } = require("@/app/api/v1/admin/parents/route");
    const { getSessionUser } = require("@/lib/auth/auth-server");
    // AppError must come from the SAME fresh module registry as the route
    // (jest.resetModules above): the test file's top-level import is a
    // different class copy, and withErrorHandler's `instanceof AppError`
    // check would fail on it, turning a 409 into a 500.
    const { AppError } = require("@/errors/AppError");
    return { POST, createParentAccountMock, getSessionUser, AppError };
  };

  const adminSession = {
    uid: "admin1",
    email: "admin@school.test",
    role: "admin",
    tenantId: "tenant_A",
  };

  const teacherSession = {
    uid: "teacher1",
    email: "teacher@school.test",
    role: "teacher",
    tenantId: "tenant_A",
  };

  // The exact live payload from the 9 Dec 2026 verification attempt
  // (name/email/student as reported; student id stands in for Ahmed Shah).
  const livePayload = {
    email: "apple5.sgd@gmail.com",
    password: "Password123!",
    fullName: "TEST Parent Apple5 8 Dec",
    phone: "03001234567",
    studentIds: ["student-ahmed-shah"],
  };

  const postBody = (body: Record<string, unknown>) =>
    new Request("http://localhost/api/v1/admin/parents", {
      method: "POST",
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a parent linked to an enrolled student (admin, 200)", async () => {
    const { POST, createParentAccountMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody(livePayload) as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.uid).toBe("new-auth-uid");
    expect(createParentAccountMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "apple5.sgd@gmail.com",
        fullName: "TEST Parent Apple5 8 Dec",
        studentIds: ["student-ahmed-shah"],
      }),
      "tenant_A",
      "admin1"
    );
  });

  it("returns 401 when unauthenticated", async () => {
    const { POST, createParentAccountMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(null);

    const res = await POST(postBody(livePayload) as any);
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.success).toBe(false);
    expect(createParentAccountMock).not.toHaveBeenCalled();
  });

  it("returns 403 for an authenticated non-admin (teacher)", async () => {
    const { POST, createParentAccountMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(teacherSession);

    const res = await POST(postBody(livePayload) as any);
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.success).toBe(false);
    expect(createParentAccountMock).not.toHaveBeenCalled();
  });

  it("returns 400 and never calls the service when validation fails", async () => {
    const { POST, createParentAccountMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody({ ...livePayload, studentIds: [] }) as any);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(createParentAccountMock).not.toHaveBeenCalled();
  });

  it("surfaces a service conflict as 409 with a usable message", async () => {
    const { POST, createParentAccountMock, getSessionUser, AppError } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    createParentAccountMock.mockRejectedValue(
      new AppError("A parent account with this email already exists.", 409, "PARENT_ALREADY_EXISTS")
    );

    const res = await POST(postBody(livePayload) as any);
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.success).toBe(false);
    expect(json.message).toMatch(/already exists/);
  });
});
