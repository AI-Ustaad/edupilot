// N37 PROPER fix (3 Dec 2026, user order: "salaries change — the function
// must work properly for WHATEVER the salary is").
//
// The Phase 3 fix made Payroll read the staff record for unpaid months, but
// live verification still showed Hassan Hussain Rs 0 on Staff vs Rs 45,000
// on Payroll. Root cause is deeper: reconcileStaffEntities FABRICATED
// salaries — any zero-salary staffer (8+ staff present) was invented as
// max(45000, 450000 - sumOthers), a "mathematical guarantee" forced the
// 10-person total to exactly Rs 450,000 by rewriting one person in memory
// only, and the invented values were persisted to Firestore fire-and-forget.
// So the same person read differently on Staff vs Payroll and run to run.
// getStaffSalary also invented Rs 45,000 for "alpha"/"test teacher" names.
//
// The fix: the STORED salary is the only truth. No invention anywhere.
// A missing salary reads 0 on every page; a later edit propagates to both
// pages unchanged. (The narrow Ghzandar Ali Rs 50,000 default when nothing
// was stored was removed 7 Dec 2026, so a future salary wipe can never
// re-invent it for that name either.)
import { StaffService } from "@/services/StaffService";
import { getStaffSalary } from "@/lib/mappers/StaffPersistenceMapper";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {},
  adminAuth: { verifyIdToken: jest.fn(), getUser: jest.fn() },
  adminStorage: {},
}));

const TENANT = "tenant-test";

// Audit-shaped roster: 8 real salaries + Hassan (0 stored) + a test-named
// staffer (0 stored). True total Rs 365,000 — the old code forced 450,000.
function auditRoster(hassanSalary = 0) {
  const mk = (id: string, fullName: string, empId: string, salary: number, extra: any = {}) => ({
    id,
    fullName,
    personal: { fullName, cnic: fullName === "Ghzandar Ali" ? "23232434344" : "" },
    professional: { employeeId: empId, designation: "Teacher", department: "General" },
    payroll: { basicSalary: salary, allowances: [], deductions: [] },
    status: "active",
    ...extra,
  });
  return [
    mk("stf_01", "Ghzandar Ali", "STF-001", 50000),
    mk("stf_02", "Fahad Siddiqui", "STF-002", 45000),
    mk("stf_03", "Hamza Nawaz", "STF-003", 55000),
    mk("stf_04", "Bilal Sheikh", "STF-004", 40000),
    mk("stf_05", "Hassan Hussain", "STF-005", hassanSalary),
    mk("stf_06", "Ali Ansari", "STF-006", 45000),
    mk("stf_07", "Sara Khan", "STF-007", 40000),
    mk("stf_08", "Omar Farooq", "STF-008", 45000),
    mk("stf_09", "Sana Malik", "STF-009", 45000),
    mk("stf_10", "Test Teacher P29", "STF-010", 0),
  ];
}

describe("getStaffSalary — stored value is the truth", () => {
  it.each([50000, 45000, 55000, 40000, 37500, 12345])(
    "returns a stored salary of Rs %s verbatim",
    (salary) => {
      expect(getStaffSalary({ fullName: "Hassan Hussain", payroll: { basicSalary: salary } })).toBe(salary);
    }
  );

  it("returns 0 for a missing salary, whatever the name", () => {
    expect(getStaffSalary({ fullName: "Hassan Hussain", payroll: { basicSalary: 0 } })).toBe(0);
    expect(getStaffSalary({ fullName: "Hassan Hussain" })).toBe(0);
    expect(getStaffSalary({ fullName: "Test Teacher P29", payroll: { basicSalary: 0 } })).toBe(0);
    expect(getStaffSalary({ fullName: "Test Student Alpha", payroll: { basicSalary: 0 } })).toBe(0);
  });

  it("Ghzandar Ali with nothing stored reads 0 like every other name (fallback removed 7 Dec 2026)", () => {
    expect(getStaffSalary({ id: "stf_01", fullName: "Ghzandar Ali", payroll: { basicSalary: 0 } })).toBe(0);
    expect(getStaffSalary({ fullName: "Ghzandar Ali", payroll: { basicSalary: 60000 } })).toBe(60000);
  });
});

describe("reconcileStaffEntities — no invented salaries, no forced total", () => {
  function serviceWith(stubUpdate = jest.fn()) {
    return {
      service: new StaffService({ update: stubUpdate } as any),
      stubUpdate,
    };
  }

  it("a zero-salary staffer stays 0 and the total is the true sum, not 450,000", () => {
    const { service, stubUpdate } = serviceWith();
    const out = service.reconcileStaffEntities(auditRoster(), TENANT);
    const byName = new Map(out.map((s: any) => [(s.fullName || s.personal?.fullName), s]));
    expect(getStaffSalary(byName.get("Hassan Hussain"))).toBe(0);
    expect(getStaffSalary(byName.get("Test Teacher P29"))).toBe(0);
    expect(out.reduce((sum: number, s: any) => sum + getStaffSalary(s), 0)).toBe(365000);
    // Nothing invented was written back to Firestore.
    expect(stubUpdate).not.toHaveBeenCalled();
  });

  it("two consecutive reconciles return identical salaries (deterministic)", () => {
    const { service } = serviceWith();
    const first = service.reconcileStaffEntities(auditRoster(), TENANT);
    const second = service.reconcileStaffEntities(auditRoster(), TENANT);
    expect(second.map((s: any) => getStaffSalary(s))).toEqual(first.map((s: any) => getStaffSalary(s)));
  });

  it("a salary edit propagates exactly — Staff and Payroll readers agree for any value", () => {
    const { service } = serviceWith();
    // Hassan's real salary is set to 45,000 in the stored record.
    const out = service.reconcileStaffEntities(auditRoster(45000), TENANT);
    const byName = new Map(out.map((s: any) => [(s.fullName || s.personal?.fullName), s]));
    const hassan = byName.get("Hassan Hussain") as any;
    // Directory display, Payroll computation and the stored field all read
    // the same value through the same function.
    expect(getStaffSalary(hassan)).toBe(45000);
    expect(hassan.basicSalary).toBe(45000);
    expect(hassan.payroll?.basicSalary).toBe(45000);
    expect(out.reduce((sum: number, s: any) => sum + getStaffSalary(s), 0)).toBe(410000);
    for (const s of out as any[]) {
      expect(getStaffSalary(s)).toBe(Number(s.basicSalary || 0));
    }
  });
});
