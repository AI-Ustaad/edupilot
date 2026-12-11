// Per-type email-alert toggles API (Top 10 #2): GET /admin/alerts returns
// the delivery log + toggles (read-only); PUT persists a partial toggle
// update via ParentAlertService and rejects unknown/non-boolean toggles.
import { GET, PUT } from "@/app/api/v1/admin/alerts/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { ParentAlertService } from "@/services/parent-alert.service";
import { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/services/parent-alert.service", () => ({
  ParentAlertService: jest.fn(),
}));
jest.mock("@/repositories/alert-delivery.repository", () => ({
  AlertDeliveryRepository: jest.fn(),
}));

const ALL_ON = { absence: true, "fee-due": true, results: true, "payment-receipt": true };
const mockService = {
  getEmailAlertToggles: jest.fn(),
  updateEmailAlertToggles: jest.fn(),
};
const mockRepo = { listByTenant: jest.fn() };

function adminSession() {
  (getSessionUser as jest.Mock).mockResolvedValue({
    uid: "admin-1",
    tenantId: "tenant-1",
    role: "admin",
  });
}

describe("/api/v1/admin/alerts email toggles", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ParentAlertService as jest.Mock).mockImplementation(() => mockService);
    (AlertDeliveryRepository as jest.Mock).mockImplementation(() => mockRepo);
    mockRepo.listByTenant.mockResolvedValue([]);
    mockService.getEmailAlertToggles.mockResolvedValue(ALL_ON);
    mockService.updateEmailAlertToggles.mockResolvedValue({ ...ALL_ON, absence: false });
  });

  it("GET returns deliveries + toggles and writes nothing", async () => {
    adminSession();
    const res = await GET(new Request("http://localhost/api/v1/admin/alerts") as any, {} as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.emailAlertToggles).toEqual(ALL_ON);
    expect(body.data.deliveries).toEqual([]);
    expect(mockService.updateEmailAlertToggles).not.toHaveBeenCalled();
  });

  it("PUT persists a partial toggle update for the tenant", async () => {
    adminSession();
    const req = new Request("http://localhost/api/v1/admin/alerts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ toggles: { absence: false } }),
    });
    const res = await PUT(req as any, {} as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.emailAlertToggles).toEqual({ ...ALL_ON, absence: false });
    expect(mockService.updateEmailAlertToggles).toHaveBeenCalledWith("tenant-1", { absence: false });
  });

  it.each([
    ["unknown toggle type", { toggles: { whatsapp: false } }],
    ["test type is not toggleable", { toggles: { test: false } }],
    ["non-boolean value", { toggles: { absence: "off" } }],
    ["empty toggles", { toggles: {} }],
    ["missing toggles", {}],
  ])("PUT rejects %s with 400 and writes nothing", async (_label, payload) => {
    adminSession();
    const req = new Request("http://localhost/api/v1/admin/alerts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const res = await PUT(req as any, {} as any);
    expect(res.status).toBe(400);
    expect(mockService.updateEmailAlertToggles).not.toHaveBeenCalled();
  });

  it("PUT is forbidden without alerts.manage", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "parent-1",
      tenantId: "tenant-1",
      role: "parent",
    });
    const req = new Request("http://localhost/api/v1/admin/alerts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ toggles: { absence: false } }),
    });
    const res = await PUT(req as any, {} as any);
    expect(res.status).toBe(403);
    expect(mockService.updateEmailAlertToggles).not.toHaveBeenCalled();
  });
});
