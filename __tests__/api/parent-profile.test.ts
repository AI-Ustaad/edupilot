// Batch 3 item 3 — GET /api/v1/parents/profile.
// Parent-only (admins also hold parents.view, so the route checks the
// role explicitly), own data only (identity + tenant from the session,
// no id parameter), 404 when the session parent has no profile record.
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

describe("GET /api/v1/parents/profile (batch 3 item 3)", () => {
  const profile = {
    name: "Test Parent",
    email: "parent@test.local",
    phone: "03001234567",
    children: [
      { id: "student-1", fullName: "Child One", classGrade: "Class 1", section: "A", rollNumber: 1 },
    ],
  };

  const loadRoute = (profileResult: any = profile) => {
    jest.resetModules();

    const getOwnProfileMock = jest.fn().mockResolvedValue(profileResult);
    jest.doMock("@/services/parents.service", () => ({
      ParentsService: jest.fn(function () {
        this.getOwnProfile = getOwnProfileMock;
        return this;
      }),
    }));

    const { GET } = require("@/app/api/v1/parents/profile/route");
    const { getSessionUser } = require("@/lib/auth/auth-server");
    return { GET, getOwnProfileMock, getSessionUser };
  };

  const parentSession = {
    uid: "parent-uid-1",
    email: "parent@test.local",
    role: "parent",
    tenantId: "tenant_A",
  };

  const getReq = () =>
    new Request("http://localhost/api/v1/parents/profile", { method: "GET" });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the session parent's own profile (200)", async () => {
    const { GET, getOwnProfileMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(parentSession);

    const res = await GET(getReq() as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data).toEqual(profile);
    // Identity + tenant come from the session only.
    expect(getOwnProfileMock).toHaveBeenCalledWith("parent-uid-1", "tenant_A");
  });

  it("returns 401 when unauthenticated", async () => {
    const { GET, getOwnProfileMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(null);

    const res = await GET(getReq() as any);

    expect(res.status).toBe(401);
    expect(getOwnProfileMock).not.toHaveBeenCalled();
  });

  it.each(["admin", "schoolAdmin", "teacher", "student", "accountant"])(
    "returns 403 for a non-parent (%s) and never calls the service",
    async (role) => {
      const { GET, getOwnProfileMock, getSessionUser } = loadRoute();
      getSessionUser.mockResolvedValue({
        uid: `${role}1`,
        email: `${role}@school.test`,
        role,
        tenantId: "tenant_A",
      });

      const res = await GET(getReq() as any);
      const json = await res.json();

      expect(res.status).toBe(403);
      expect(json.success).toBe(false);
      expect(getOwnProfileMock).not.toHaveBeenCalled();
    }
  );

  it("returns 404 when the session parent has no profile record in this tenant", async () => {
    const { GET, getSessionUser } = loadRoute(null);
    getSessionUser.mockResolvedValue(parentSession);

    const res = await GET(getReq() as any);
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(json.success).toBe(false);
    expect(json.data).toBeNull();
  });
});
