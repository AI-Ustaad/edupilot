// Batch 3 item 4 — GET /api/v1/parents/child/[id].
// Parent-only, own linked child only: any other ID is a plain 404
// (same as missing), and the health summary is read only after the
// ownership check passes.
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

describe("GET /api/v1/parents/child/[id] (batch 3 item 4)", () => {
  const child = {
    id: "student-1",
    fullName: "Child One",
    classGrade: "Class 1",
    section: "A",
    rollNumber: 1,
    guardian: { name: "Test Parent", relation: "Father", phone: "03001234567", email: null },
    emergencyContactPhone: "03007654321",
  };
  const healthRecord = {
    bloodGroup: "O+",
    allergies: ["Peanuts"],
    chronicConditions: [],
    emergencyContacts: [{ name: "Test Parent", relation: "Father", phone: "03001234567" }],
    medicalNotes: "must not be in the summary",
  };

  const loadRoute = ({
    childResult = child as any,
    healthResult = healthRecord as any,
    healthThrows = false,
  } = {}) => {
    jest.resetModules();

    const getOwnChildMock = jest.fn().mockResolvedValue(childResult);
    jest.doMock("@/services/parents.service", () => ({
      ParentsService: jest.fn(function () {
        this.getOwnChild = getOwnChildMock;
        return this;
      }),
    }));

    const getHealthMock = healthThrows
      ? jest.fn().mockRejectedValue(new Error("health read failed"))
      : jest.fn().mockResolvedValue(healthResult);
    jest.doMock("@/services/health.service", () => ({
      HealthService: jest.fn(function () {
        this.getHealth = getHealthMock;
        return this;
      }),
    }));

    const { GET } = require("@/app/api/v1/parents/child/[id]/route");
    const { getSessionUser } = require("@/lib/auth/auth-server");
    return { GET, getOwnChildMock, getHealthMock, getSessionUser };
  };

  const parentSession = {
    uid: "parent-uid-1",
    email: "parent@test.local",
    role: "parent",
    tenantId: "tenant_A",
  };

  const getReq = (id = "student-1") =>
    new Request(`http://localhost/api/v1/parents/child/${id}`, { method: "GET" });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the linked child with a health summary (200)", async () => {
    const { GET, getOwnChildMock, getHealthMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(parentSession);

    const res = await GET(getReq() as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(getOwnChildMock).toHaveBeenCalledWith("parent-uid-1", "student-1", "tenant_A");
    expect(getHealthMock).toHaveBeenCalledWith("student-1", "tenant_A");
    expect(json.data).toEqual({
      ...child,
      healthSummary: {
        bloodGroup: "O+",
        allergies: ["Peanuts"],
        chronicConditions: [],
        emergencyContacts: healthRecord.emergencyContacts,
      },
    });
    // Summary only — free-text medical notes stay on /parent/health.
    expect(JSON.stringify(json)).not.toContain("must not be in the summary");
  });

  it("returns 404 for another family's child and never reads health", async () => {
    const { GET, getHealthMock, getSessionUser } = loadRoute({ childResult: null });
    getSessionUser.mockResolvedValue(parentSession);

    const res = await GET(getReq("student-999") as any);
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(json.success).toBe(false);
    expect(json.data).toBeNull();
    expect(getHealthMock).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    const { GET, getOwnChildMock, getSessionUser } = loadRoute();
    getSessionUser.mockResolvedValue(null);

    const res = await GET(getReq() as any);

    expect(res.status).toBe(401);
    expect(getOwnChildMock).not.toHaveBeenCalled();
  });

  it.each(["admin", "schoolAdmin", "teacher", "student"])(
    "returns 403 for a non-parent (%s) and never calls the service",
    async (role) => {
      const { GET, getOwnChildMock, getHealthMock, getSessionUser } = loadRoute();
      getSessionUser.mockResolvedValue({
        uid: `${role}1`,
        email: `${role}@school.test`,
        role,
        tenantId: "tenant_A",
      });

      const res = await GET(getReq() as any);

      expect(res.status).toBe(403);
      expect(getOwnChildMock).not.toHaveBeenCalled();
      expect(getHealthMock).not.toHaveBeenCalled();
    }
  );

  it("still returns the child when the health read fails (summary null)", async () => {
    const { GET, getSessionUser } = loadRoute({ healthThrows: true });
    getSessionUser.mockResolvedValue(parentSession);

    const res = await GET(getReq() as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.id).toBe("student-1");
    expect(json.data.healthSummary).toBeNull();
  });
});
