import { Request } from "node-fetch";

jest.mock("@/lib/auth/auth-server");

const mockAuditLog = jest.fn();
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(function () {
    this.log = mockAuditLog;
    return this;
  }),
}));

describe("Register User API (T4: admin-only)", () => {
  const loadRoute = (opts?: { rateLimited?: boolean }) => {
    jest.resetModules();

    const registerUserMock = jest.fn();
    registerUserMock.mockResolvedValue({
      uid: "user123",
      user: { uid: "user123", email: "test@test.com", role: "student", tenantId: "tenant_A", onboardingRequired: false },
    });
    jest.doMock("@/services/auth.service", () => ({
      AuthService: jest.fn(function () {
        this.registerUser = registerUserMock;
        return this;
      }),
    }));

    if (opts?.rateLimited) {
      jest.doMock("@/lib/ratelimit", () => ({
        authRateLimit: {
          limit: jest.fn().mockResolvedValue({ success: false, reset: 0 }),
        },
      }));
    }

    const { POST } = require("@/app/api/v1/auth/register-user/route");
    const { getSessionUser } = require("@/lib/auth/auth-server");
    return { POST, registerUserMock, getSessionUser };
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

  const postBody = (body: Record<string, unknown>) =>
    new Request("http://localhost/api/v1/auth/register-user", {
      method: "POST",
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("POST returns 401 when unauthenticated", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(null);

    const res = await POST(postBody({ email: "test@test.com", password: "password123", name: "Test User" }) as any);
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.success).toBe(false);
    expect(registerUserMock).not.toHaveBeenCalled();
  });

  it("POST returns 403 for an authenticated non-admin (teacher)", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(teacherSession);

    const res = await POST(postBody({ email: "test@test.com", password: "password123", name: "Test User" }) as any);
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.success).toBe(false);
    expect(registerUserMock).not.toHaveBeenCalled();
  });

  it("POST creates the user in the admin's tenant, ignoring body tenantId", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    registerUserMock.mockResolvedValue({
      uid: "user123",
      user: { uid: "user123", email: "test@test.com", role: "student", tenantId: "tenant_A", onboardingRequired: false },
    });

    const res = await POST(
      postBody({ email: "test@test.com", password: "password123", name: "Test User", tenantId: "tenant_B" }) as any
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(registerUserMock).toHaveBeenCalledWith("test@test.com", "password123", "student", "tenant_A");
    expect(registerUserMock.mock.calls[0][3]).not.toBe("tenant_B");
  });

  it("POST audit-logs the creation in the admin's tenant", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    registerUserMock.mockResolvedValue({
      uid: "user123",
      user: { uid: "user123", email: "test@test.com", role: "student", tenantId: "tenant_A", onboardingRequired: false },
    });

    const res = await POST(postBody({ email: "test@test.com", password: "password123", name: "Test User" }) as any);
    expect(res.status).toBe(200);
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "user.registered",
        userId: "admin1",
        tenantId: "tenant_A",
        entityId: "user123",
        entityType: "user",
      })
    );
  });

  it.each(["superAdmin", "admin", "schoolAdmin", "teacher", "parent"])(
    "POST ignores client-provided role %s and forces student",
    async (role) => {
      const { POST, registerUserMock, getSessionUser } = loadRoute();
      getSessionUser.mockResolvedValue(adminSession);
      registerUserMock.mockResolvedValue({
        uid: "user456",
        user: { uid: "user456", email: "x@test.com", role: "student", tenantId: "tenant_A", onboardingRequired: false },
      });

      const res = await POST(
        postBody({ email: "x@test.com", password: "password123", name: "X User", role }) as any
      );
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(registerUserMock).toHaveBeenCalledWith("x@test.com", "password123", "student", "tenant_A");
    }
  );

  it("POST returns 400 for missing required fields", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody({ email: "test@test.com" }) as any);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(registerUserMock).not.toHaveBeenCalled();
  });

  it("POST returns 400 for an invalid email, a short password, or a short name", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);

    const cases = [
      { email: "not-an-email", password: "password123", name: "Test User" },
      { email: "test@test.com", password: "short", name: "Test User" },
      { email: "test@test.com", password: "password123", name: "T" },
    ];
    for (const body of cases) {
      const res = await POST(postBody(body) as any);
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.success).toBe(false);
    }
    expect(registerUserMock).not.toHaveBeenCalled();
  });

  it("POST returns 409 without leaking details when the email already exists", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    const firebaseError = new Error("The email address is already in use by another account.") as Error & {
      code: string;
    };
    firebaseError.code = "auth/email-already-in-use";
    registerUserMock.mockRejectedValue(firebaseError);

    const res = await POST(
      postBody({ email: "existing@test.com", password: "password123", name: "Existing" }) as any
    );
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.success).toBe(false);
    expect(JSON.stringify(json)).not.toContain("already in use");
    expect(JSON.stringify(json)).not.toContain("auth/email-already-in-use");
  });

  it("POST returns a generic 400 and never echoes internal errors", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(adminSession);
    registerUserMock.mockRejectedValue(new Error("Firebase internal boom: project secret xyz"));

    const res = await POST(
      postBody({ email: "test@test.com", password: "password123", name: "Test User" }) as any
    );
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(JSON.stringify(json)).not.toContain("boom");
    expect(JSON.stringify(json)).not.toContain("xyz");
  });

  it("POST still applies the rate limiter (429 when the limiter refuses)", async () => {
    const { POST, registerUserMock, getSessionUser } = loadRoute({ rateLimited: true });
    getSessionUser.mockResolvedValue(adminSession);

    const res = await POST(postBody({ email: "test@test.com", password: "password123", name: "Test User" }) as any);
    const json = await res.json();

    expect(res.status).toBe(429);
    expect(json.error).toBe("Too many requests");
    expect(registerUserMock).not.toHaveBeenCalled();
  });
});
