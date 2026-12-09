// T10 regression tests: every accepted super-admin role spelling must pass
// the super-admin routes. Before the fix, telemetry/analytics accept ONLY
// "superAdmin" and reject "super_admin" / "super-admin" with 403, even though
// SUPER_ADMIN_ROLES (lib/auth/rbac-guard.ts) accepts all three spellings.
import { GET as telemetryGET } from "@/app/api/v1/super-admin/telemetry/route";
import { GET as analyticsGET } from "@/app/api/v1/super-admin/analytics/route";
import { GET as tenantsGET } from "@/app/api/v1/super-admin/tenants/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { TenantRepository } from "@/repositories/tenant.repository";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/repositories/tenant.repository");
jest.mock("@/services/telemetry.service", () => ({
  TelemetryService: jest.fn().mockImplementation(() => ({
    getSaaSMetrics: jest.fn().mockResolvedValue({ students: 0 }),
  })),
}));
jest.mock("@/services/analytics.service", () => ({
  AnalyticsService: jest.fn().mockImplementation(() => ({
    getTenantAnalytics: jest.fn().mockResolvedValue({ students: 0 }),
    getAllTenantsAnalytics: jest.fn().mockResolvedValue([]),
  })),
}));
jest.mock("@/lib/logger/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const SUPER_ADMIN_SPELLINGS = ["superAdmin", "super_admin", "super-admin"];

describe("super-admin routes accept every SUPER_ADMIN_ROLES spelling [T10]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(SUPER_ADMIN_SPELLINGS)(
    "telemetry: role %s returns 200",
    async (role) => {
      (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role });
      const res = await telemetryGET();
      expect(res.status).toBe(200);
    }
  );

  it.each(SUPER_ADMIN_SPELLINGS)(
    "analytics: role %s returns 200",
    async (role) => {
      (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role });
      const req = new Request("http://localhost/api/v1/super-admin/analytics");
      const res = await analyticsGET(req as any, {});
      expect(res.status).toBe(200);
    }
  );

  it.each(SUPER_ADMIN_SPELLINGS)(
    "tenants: role %s returns 200",
    async (role) => {
      (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role });
      (TenantRepository.prototype.listAll as jest.Mock).mockResolvedValue([]);
      const req = new Request("http://localhost/api/v1/super-admin/tenants");
      const res = await tenantsGET(req as any, {});
      expect(res.status).toBe(200);
    }
  );

  it("telemetry: plain admin still gets 403", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role: "admin" });
    const res = await telemetryGET();
    expect(res.status).toBe(403);
  });

  it("analytics: plain admin still gets 403", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role: "admin" });
    const req = new Request("http://localhost/api/v1/super-admin/analytics");
    const res = await analyticsGET(req as any, {});
    expect(res.status).toBe(403);
  });

  it("tenants: plain admin still gets 403", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", role: "admin" });
    const req = new Request("http://localhost/api/v1/super-admin/tenants");
    const res = await tenantsGET(req as any, {});
    expect(res.status).toBe(403);
  });
});
