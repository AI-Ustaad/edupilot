// T11: PayrollService talks to PayrollRepository, never to adminDb.
// The repository is injected; StaffService and AuditService are mocked.
jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

jest.mock("@/services/StaffService", () => {
  const list = jest.fn();
  const StaffService = jest.fn().mockImplementation(() => ({ list }));
  (StaffService as unknown as { mockStaffList: jest.Mock }).mockStaffList = list;
  return { StaffService };
});

jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn().mockImplementation(() => ({
    log: jest.fn().mockResolvedValue(undefined),
  })),
}));

import { PayrollService } from "@/services/PayrollService";
import { StaffService } from "@/services/StaffService";
import type { IPayrollRepository } from "@/interfaces/IPayrollRepository";

const mockStaffList = (StaffService as unknown as { mockStaffList: jest.Mock }).mockStaffList;

const STAFF = [
  {
    id: "stf_01",
    fullName: "Ghzandar Ali",
    personal: { fullName: "Ghzandar Ali" },
    professional: { employeeId: "STF-001", designation: "Senior Teacher", department: "Science" },
    payroll: { basicSalary: 65000, allowances: [], deductions: [] },
    status: "active",
  },
  {
    id: "stf_02",
    fullName: "Hassan Hussain",
    personal: { fullName: "Hassan Hussain" },
    professional: { employeeId: "STF-002", designation: "Teacher", department: "General" },
    payroll: { basicSalary: 45000, allowances: [], deductions: [] },
    status: "active",
  },
];

function mockPayrollRepo(): IPayrollRepository & {
  findByTenantAndMonth: jest.Mock;
  findById: jest.Mock;
  save: jest.Mock;
  saveBatch: jest.Mock;
} {
  return {
    findByTenantAndMonth: jest.fn().mockResolvedValue([]),
    findById: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue(undefined),
    saveBatch: jest.fn().mockResolvedValue(undefined),
  };
}

describe("T11: PayrollService uses PayrollRepository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStaffList.mockResolvedValue(STAFF);
  });

  it("getMonthlyPayroll keeps a Paid month's snapshot and builds Pending from staff", async () => {
    const repo = mockPayrollRepo();
    repo.findByTenantAndMonth.mockResolvedValue([
      { id: "payroll_stf_01_December_2026", staffId: "stf_01", status: "Paid", basicSalary: 50000, paymentMethod: "Bank Transfer", paidAt: "2026-12-01T00:00:00.000Z", paidBy: "admin-1" },
    ]);
    const service = new PayrollService(repo);

    const summary = await service.getMonthlyPayroll("tenant-1", "December 2026");

    expect(repo.findByTenantAndMonth).toHaveBeenCalledWith("tenant-1", "December 2026");
    expect(summary.totalStaff).toBe(2);
    expect(summary.paidStaffCount).toBe(1);
    expect(summary.pendingStaffCount).toBe(1);
    // Paid month keeps its stored snapshot (50000), not the live 65000.
    expect(summary.records.find((r) => r.staffId === "stf_01")?.basicSalary).toBe(50000);
    // Pending month is built from the live staff record.
    expect(summary.records.find((r) => r.staffId === "stf_02")?.basicSalary).toBe(45000);
  });

  it("markPaid updates an existing entry through the repository", async () => {
    const repo = mockPayrollRepo();
    repo.findById.mockResolvedValue({
      id: "payroll_stf_02_December_2026",
      staffId: "stf_02",
      status: "Pending",
      basicSalary: 45000,
    });
    const service = new PayrollService(repo);

    const record = await service.markPaid("tenant-1", "stf_02", "December 2026", "Paid", "Cash", "admin-1");

    expect(repo.findById).toHaveBeenCalledWith("payroll_stf_02_December_2026");
    expect(repo.save).toHaveBeenCalledWith(
      "payroll_stf_02_December_2026",
      expect.objectContaining({ status: "Paid", paymentMethod: "Cash", paidBy: "admin-1", basicSalary: 45000 })
    );
    // The stored document must not gain an `id` field from the repository shape.
    expect(repo.save.mock.calls[0][1]).not.toHaveProperty("id");
    expect(record.id).toBe("payroll_stf_02_December_2026");
    expect(record.status).toBe("Paid");
  });

  it("markAllPaid batch-writes pending records and returns their count", async () => {
    const repo = mockPayrollRepo();
    const service = new PayrollService(repo);

    const count = await service.markAllPaid("tenant-1", "December 2026", "Cash", "admin-1");

    expect(count).toBe(2);
    expect(repo.saveBatch).toHaveBeenCalledTimes(1);
    const entries = repo.saveBatch.mock.calls[0][0];
    expect(entries).toHaveLength(2);
    expect(entries[0].data).toEqual(
      expect.objectContaining({ status: "Paid", paymentMethod: "Cash", paidBy: "admin-1" })
    );
  });
});
