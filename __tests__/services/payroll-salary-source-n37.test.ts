// __tests__/services/payroll-salary-source-n37.test.ts
// N37 (3 Dec 2026 audit): Staff directory and Payroll disagreed per
// person — Hassan Hussain Rs 0 in Staff vs Rs 45,000 in Payroll,
// TEST-P29 Rs 45,000 in Staff vs Rs 0 in Payroll — while the totals
// still agreed at Rs 450,000.
//
// Root cause: getMonthlyPayroll preferred the stored `payroll`
// collection doc's basicSalary (a snapshot from when the doc was
// created) over the live staff record. The staff record is the single
// source of truth; only a Paid month keeps its snapshot (money already
// paid is history and must not be rewritten by a later salary edit).
import { PayrollService } from "@/services/PayrollService";
import { adminDb } from "@/lib/firebase-admin";

// Mock Firebase Admin with a seedable in-memory payroll store.
jest.mock("@/lib/firebase-admin", () => {
  const store = new Map<string, any>();
  return {
    adminDb: {
      collection: jest.fn((colName: string) => ({
        where: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        get: jest.fn(async () => {
          if (colName === "payroll") {
            const docs = Array.from(store.entries()).map(([id, data]) => ({
              id,
              data: () => data,
            }));
            return { empty: docs.length === 0, docs };
          }
          return { empty: true, docs: [] };
        }),
        doc: jest.fn((id: string) => ({
          id,
          get: jest.fn(async () => ({
            exists: store.has(id),
            data: () => store.get(id),
          })),
          set: jest.fn(async (data: any) => {
            store.set(id, data);
          }),
          update: jest.fn(async (data: any) => {
            const current = store.get(id) || {};
            store.set(id, { ...current, ...data });
          }),
        })),
      })),
      batch: jest.fn(() => ({ set: jest.fn(), commit: jest.fn(async () => {}) })),
    },
  };
});

// Mock StaffRepository: four staff with KNOWN stored salaries.
// (Fewer than 8, so the roster plug in reconcileStaffEntities does not
// fire and the stored values pass through unchanged.)
jest.mock("@/repositories/staff.repository", () => ({
  StaffRepository: jest.fn().mockImplementation(() => ({
    findAll: jest.fn(async () => [
      {
        id: "stf_01",
        fullName: "Ghzandar Ali",
        personal: { fullName: "Ghzandar Ali" },
        professional: { employeeId: "STF-001", designation: "Senior Teacher", department: "Science" },
        payroll: { basicSalary: 65000, allowances: [{ title: "Transport", amount: 5000 }], deductions: [] },
        status: "active",
      },
      {
        // Audit mirror: no salary stored (Staff shows Rs 0).
        id: "stf_02",
        fullName: "Hassan Hussain",
        personal: { fullName: "Hassan Hussain" },
        professional: { employeeId: "STF-002", designation: "Teacher", department: "General" },
        payroll: { basicSalary: 0, allowances: [], deductions: [] },
        status: "active",
      },
      {
        // Audit mirror: Rs 45,000 stored in the staff record.
        id: "stf_03",
        fullName: "Test Teacher P29",
        personal: { fullName: "Test Teacher P29" },
        professional: { employeeId: "STF-003", designation: "Teacher", department: "General" },
        payroll: { basicSalary: 45000, allowances: [], deductions: [] },
        status: "active",
      },
      {
        id: "stf_04",
        fullName: "Fatima Noor",
        personal: { fullName: "Fatima Noor" },
        professional: { employeeId: "STF-004", designation: "Teacher", department: "English" },
        payroll: { basicSalary: 55000, allowances: [], deductions: [] },
        status: "active",
      },
    ]),
    update: jest.fn(async () => {}),
  })),
}));

describe("N37 payroll salary source of truth", () => {
  const tenantId = "tenant_ghs_sahiwal";
  const month = "November 2026";
  const payrollService = new PayrollService();

  beforeAll(async () => {
    // Stale snapshots in the `payroll` collection, as found in the audit:
    // Hassan's doc says 45,000 while his staff record says 0;
    // TEST-P29's doc says 0 while its staff record says 45,000.
    // Fatima's doc is a PAID month with its own snapshot (40,000).
    await adminDb.collection("payroll").doc("payroll_stf_02_November_2026").set({
      tenantId, staffId: "stf_02", month, basicSalary: 45000,
      allowances: [], deductions: [], status: "Pending",
    });
    await adminDb.collection("payroll").doc("payroll_stf_03_November_2026").set({
      tenantId, staffId: "stf_03", month, basicSalary: 0,
      allowances: [], deductions: [], status: "Pending",
    });
    await adminDb.collection("payroll").doc("payroll_stf_04_November_2026").set({
      tenantId, staffId: "stf_04", month, basicSalary: 40000,
      allowances: [{ title: "Old Allowance", amount: 1000 }], deductions: [],
      status: "Paid",
    });
  });

  test("an UNPAID month uses the staff record, not the stale payroll snapshot", async () => {
    const summary = await payrollService.getMonthlyPayroll(tenantId, month);
    const byId = new Map(summary.records.map((r) => [r.staffId, r]));

    // Hassan: staff record 0 wins over the stale 45,000 snapshot.
    expect(byId.get("stf_02")?.basicSalary).toBe(0);
    // TEST-P29: staff record 45,000 wins over the stale 0 snapshot.
    expect(byId.get("stf_03")?.basicSalary).toBe(45000);
    // No snapshot at all: staff record as before.
    expect(byId.get("stf_01")?.basicSalary).toBe(65000);
    expect(byId.get("stf_01")?.netSalary).toBe(70000); // 65000 + 5000 allowance
  });

  test("a PAID month keeps its stored snapshot (history is not rewritten)", async () => {
    const summary = await payrollService.getMonthlyPayroll(tenantId, month);
    const fatima = summary.records.find((r) => r.staffId === "stf_04");
    expect(fatima?.status).toBe("Paid");
    expect(fatima?.basicSalary).toBe(40000);
    expect(fatima?.totalAllowances).toBe(1000);
  });

  test("Payroll and Staff directory now agree per person on the unpaid month", async () => {
    const summary = await payrollService.getMonthlyPayroll(tenantId, month);
    // Staff-record salaries: 65000 + 0 + 45000 + (Paid 40000 kept).
    // The unpaid three match the directory exactly; the paid one is
    // frozen history, which the directory never claimed to show.
    const unpaidTotal = summary.records
      .filter((r) => r.status !== "Paid")
      .reduce((s, r) => s + r.basicSalary, 0);
    expect(unpaidTotal).toBe(65000 + 0 + 45000);
  });
});
