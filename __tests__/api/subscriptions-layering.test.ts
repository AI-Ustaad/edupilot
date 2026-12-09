// T11: GET /api/v1/subscriptions reads usage counts through
// Student/Staff/AiUsage repositories, never via adminDb.
jest.mock("@/route-helpers", () => ({
  withErrorHandler: (handler: any) => handler,
  withAuth: (handler: any) => handler,
  withTenant: (handler: any) => handler,
}));
jest.mock("@/lib/auth/rbac", () => ({
  withPermission: () => (handler: any) => handler,
}));
jest.mock("@/lib/stripe", () => ({
  PLANS: {
    free: { id: "free", name: "Free", maxStudents: 50, maxStaff: 10 },
    starter: { id: "starter", name: "Starter", maxStudents: 200, maxStaff: 50 },
  },
}));
jest.mock("@/lib/ai/ai-quota-guard", () => ({
  resolveAiQuotaLimit: jest.fn((_: string, custom?: number) => custom ?? 50),
}));
jest.mock("@/services/subscription.service", () => ({
  SubscriptionService: jest.fn().mockImplementation(() => ({
    getSubscription: jest.fn().mockResolvedValue({ planId: "starter", status: "active" }),
    activateSubscription: jest.fn().mockResolvedValue(undefined),
  })),
}));
jest.mock("@/repositories/student.repository", () => ({
  StudentRepository: jest.fn().mockImplementation(() => ({
    countNonDeleted: jest.fn(),
  })),
}));
jest.mock("@/repositories/staff.repository", () => ({
  StaffRepository: jest.fn().mockImplementation(() => ({
    countNonTerminated: jest.fn(),
  })),
}));
jest.mock("@/repositories/ai-usage.repository", () => ({
  AiUsageRepository: jest.fn().mockImplementation(() => ({
    findByTenant: jest.fn(),
  })),
}));

import { GET } from "@/app/api/v1/subscriptions/route";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { AiUsageRepository } from "@/repositories/ai-usage.repository";

function instanceOf(MockClass: unknown) {
  return (MockClass as unknown as jest.Mock).mock.results[0].value;
}
const studentRepo = instanceOf(StudentRepository);
const staffRepo = instanceOf(StaffRepository);
const aiUsageRepo = instanceOf(AiUsageRepository);

const CTX = { tenantId: "tenant-1", user: { uid: "admin-1", role: "admin" } } as any;

describe("T11: subscriptions route reads usage via repositories", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    studentRepo.countNonDeleted.mockResolvedValue(42);
    staffRepo.countNonTerminated.mockResolvedValue(7);
    aiUsageRepo.findByTenant.mockResolvedValue([
      // current-month successful call
      { success: true, createdAt: new Date().toISOString() },
      // last-month successful call — excluded
      { success: true, createdAt: new Date("2020-01-05T00:00:00.000Z").toISOString() },
      // current-month but failed — excluded
      { success: false, createdAt: new Date().toISOString() },
      // no date at all — included, as before
      { success: true },
    ]);
  });

  it("returns repository counts and current-month AI calls", async () => {
    const res = await GET(new Request("http://localhost/api/v1/subscriptions"), CTX);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(studentRepo.countNonDeleted).toHaveBeenCalledWith("tenant-1");
    expect(staffRepo.countNonTerminated).toHaveBeenCalledWith("tenant-1");
    expect(aiUsageRepo.findByTenant).toHaveBeenCalledWith("tenant-1");
    expect(json.data.usage).toEqual({ students: 42, staff: 7, aiCalls: 2 });
    expect(json.data.plan.id).toBe("starter");
  });

  it("a failing repository call zeroes only its own count", async () => {
    studentRepo.countNonDeleted.mockRejectedValue(new Error("boom"));

    const res = await GET(new Request("http://localhost/api/v1/subscriptions"), CTX);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.usage).toEqual({ students: 0, staff: 7, aiCalls: 2 });
  });
});
