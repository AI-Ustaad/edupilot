/**
 * N39 — Billing month hardcoded to November 2026.
 *
 * Before the fix the dashboard aggregated only November records
 * (`targetMonthLabel = "November 2026"`, `targetMonthPrefix = "nov"` in
 * services/dashboard.service.ts) and the fees auto-seed created only
 * November records — so the December rollover was impossible without a
 * code change, even though the Fees page already lets the user pick
 * December.
 *
 * After the fix:
 * - the dashboard derives its month from the data (the latest feeMonth
 *   present among the tenant's fee records), falling back to the current
 *   calendar month when there are no records;
 * - the fees auto-seed (reconcileTenantFees) seeds the current calendar
 *   month via the single shared helper getCurrentBillingMonth().
 *
 * NOTE: the StudentService new-student fee record already used the
 * current calendar month (StudentService.ts:176, `new Date().toLocaleString`)
 * and its student360 "November 2026" fallbacks are display fallbacks
 * (out of scope for N39), so neither is covered here.
 */

import { getCurrentBillingMonth, resolveLatestBillingMonth, FeesService } from "@/services/fees.service";
import { DashboardService } from "@/services/dashboard.service";
import { computeFeeSummary } from "@/lib/aggregations/shared-metrics";

jest.mock("@/lib/firebase-admin", () => {
  const { createInMemoryFirestore } = require("@/__tests__/utils/inmemory-firestore");
  const db = createInMemoryFirestore();
  return {
    adminDb: db,
    adminAuth: { verifyIdToken: jest.fn(), getUser: jest.fn() },
    adminStorage: {},
    dbTimestamp: "2024-01-01T00:00:00.000Z",
    __db: db,
  };
});

const TENANT_ID = "test-tenant-n39";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

/** Current month label computed independently of the helper under test. */
function expectedCurrentLabel(now: Date = new Date()): string {
  return now.toLocaleString("en-US", { month: "long", year: "numeric" });
}

async function seedStudents(count: number): Promise<void> {
  const db = getDb();
  for (let i = 1; i <= count; i++) {
    await db.collection("students").doc(`student_${i}`).set({
      id: `student_${i}`,
      tenantId: TENANT_ID,
      fullName: `Student ${i}`,
      rollNumber: `${i}`,
      classGrade: "Class 1",
      section: "A",
      status: "active",
      monthlyFee: 5000,
    });
  }
}

async function seedFee(studentId: string, feeMonth: string, status: "paid" | "pending", docSuffix: string): Promise<void> {
  const db = getDb();
  const isPaid = status === "paid";
  await db.collection("fees").doc(`fee_${studentId}_${docSuffix}`).set({
    id: `fee_${studentId}_${docSuffix}`,
    tenantId: TENANT_ID,
    studentId,
    studentName: `Student ${studentId.replace("student_", "")}`,
    classGrade: "Class 1",
    section: "A",
    feeMonth,
    amount: 5000,
    amountPaid: isPaid ? 5000 : 0,
    amountDue: isPaid ? 0 : 5000,
    status,
    createdAt: "2026-12-01T10:00:00.000Z",
  });
}

describe("N39 — getCurrentBillingMonth (the single shared helper)", () => {
  it("returns December 2026 for an explicit December date", () => {
    expect(getCurrentBillingMonth(new Date("2026-12-05T10:00:00.000Z"))).toEqual({
      monthName: "December",
      year: "2026",
      key: "dec_2026",
      label: "December 2026",
      monthNum: "12",
    });
  });

  it("returns January 2027 for an explicit January date (year rollover)", () => {
    expect(getCurrentBillingMonth(new Date("2027-01-15T10:00:00.000Z"))).toEqual({
      monthName: "January",
      year: "2027",
      key: "jan_2027",
      label: "January 2027",
      monthNum: "01",
    });
  });

  it("defaults to the current calendar month with no argument", () => {
    expect(getCurrentBillingMonth().label).toBe(expectedCurrentLabel());
  });
});

describe("N39 — resolveLatestBillingMonth (dashboard month from the data)", () => {
  it("picks December over November when both months have records", () => {
    const result = resolveLatestBillingMonth([
      { feeMonth: "November 2026" },
      { feeMonth: "December 2026" },
      { feeMonth: "October 2026" },
    ]);
    expect(result.label).toBe("December 2026");
    expect(result.key).toBe("dec_2026");
  });

  it("stays on November when only November records exist (data wins over the current month)", () => {
    const result = resolveLatestBillingMonth([
      { feeMonth: "November 2026" },
      { feeMonth: "November 2026" },
    ]);
    expect(result.label).toBe("November 2026");
  });

  it("a later year wins over a later month in an earlier year", () => {
    const result = resolveLatestBillingMonth([
      { feeMonth: "December 2026" },
      { feeMonth: "January 2027" },
    ]);
    expect(result.label).toBe("January 2027");
  });

  it("parses 3-letter abbreviations and nested financial.feeMonth", () => {
    const result = resolveLatestBillingMonth([
      { feeMonth: "November 2026" },
      { financial: { feeMonth: "Dec 2026" } },
    ]);
    expect(result.label).toBe("December 2026");
  });

  it("falls back to the current calendar month with no records", () => {
    expect(resolveLatestBillingMonth([]).label).toBe(expectedCurrentLabel());
  });

  it("falls back to the current calendar month when no record carries a parseable month", () => {
    const result = resolveLatestBillingMonth([
      { feeMonth: "" },
      { month: "not a month" },
      { studentName: "No Month Here" },
    ]);
    expect(result.label).toBe(expectedCurrentLabel());
  });
});

describe("N39 — Dashboard follows the latest feeMonth in the records", () => {
  beforeEach(async () => {
    getDb().clear();
    await seedStudents(3);
  });

  it("shows December totals (not November) once December records exist", async () => {
    await seedFee("student_1", "November 2026", "paid", "nov2026");
    await seedFee("student_2", "November 2026", "pending", "nov2026");
    await seedFee("student_1", "December 2026", "paid", "dec2026");
    await seedFee("student_2", "December 2026", "pending", "dec2026");
    await seedFee("student_3", "December 2026", "pending", "dec2026");

    const dashboardService = new DashboardService();
    const stats = await dashboardService.getDashboardData(TENANT_ID, "2026-12-05");

    expect(stats.feeMonth.periodLabel).toBe("December 2026");
    expect(stats.feeMonth.collected).toBe(5000);
    expect(stats.feeMonth.pending).toBe(10000);
    expect(stats.feeMonth.total).toBe(15000);
    expect(stats.revenue).toBe(5000);
    // Recent payments are the December paid record only.
    expect(stats.recentPayments).toHaveLength(1);
    expect(stats.recentPayments[0].feeMonth).toBe("December 2026");
    // Class rows still sum to the headline totals.
    const pending = stats.classFeeSummary.reduce((a: number, c: any) => a + (c.pending || 0), 0);
    expect(pending).toBe(stats.feeMonth.pending);
  });

  it("matches computeFeeSummary (the Fees page source) on the December records", async () => {
    await seedFee("student_1", "November 2026", "paid", "nov2026");
    await seedFee("student_1", "December 2026", "paid", "dec2026");
    await seedFee("student_2", "December 2026", "pending", "dec2026");

    const dashboardService = new DashboardService();
    const stats = await dashboardService.getDashboardData(TENANT_ID, "2026-12-05");
    const decemberRecords = [
      { status: "paid", amount: 5000, amountPaid: 5000, amountDue: 0 },
      { status: "pending", amount: 5000, amountPaid: 0, amountDue: 5000 },
    ];
    const feesPageSummary = computeFeeSummary(decemberRecords);

    expect(stats.feeMonth.collected).toBe(feesPageSummary.totalCollected);
    expect(stats.feeMonth.pending).toBe(feesPageSummary.totalPending);
    expect(stats.feeMonth.total).toBe(feesPageSummary.grossTotal);
  });

  it("stays on November while the data is still November (no jump to the current month)", async () => {
    await seedFee("student_1", "November 2026", "paid", "nov2026");
    await seedFee("student_2", "November 2026", "pending", "nov2026");

    const dashboardService = new DashboardService();
    const stats = await dashboardService.getDashboardData(TENANT_ID, "2026-12-05");

    expect(stats.feeMonth.periodLabel).toBe("November 2026");
    expect(stats.feeMonth.collected).toBe(5000);
    expect(stats.feeMonth.pending).toBe(5000);
    expect(stats.feeMonth.total).toBe(10000);
  });

  it("falls back to the current calendar month with no fee records", async () => {
    const dashboardService = new DashboardService();
    const stats = await dashboardService.getDashboardData(TENANT_ID, "2026-12-05");

    expect(stats.feeMonth.periodLabel).toBe(expectedCurrentLabel());
    expect(stats.feeMonth.collected).toBe(0);
    expect(stats.feeMonth.pending).toBe(0);
    expect(stats.feeMonth.total).toBe(0);
  });
});

describe("N39 — Fees auto-seed uses the current calendar month", () => {
  beforeEach(async () => {
    getDb().clear();
    await seedStudents(1);
  });

  it("seeds a missing fee record for the current month, not November 2026", async () => {
    const service = new FeesService();
    const result = await service.listFees(TENANT_ID, {}, 1, 100);

    const expectedLabel = expectedCurrentLabel();
    const expectedKey = getCurrentBillingMonth().key.replace("_", "");
    expect(result.data).toHaveLength(1);
    const [firstFee] = result.data;
    expect(firstFee.feeMonth).toBe(expectedLabel);
    expect(firstFee.id).toBe(`fee_student_1_${expectedKey}`);
    expect(firstFee.status?.toLowerCase()).toBe("pending");
    expect(Number(firstFee.amount)).toBe(5000);
  });

  it("does not seed a duplicate on a second call (reconcile is idempotent)", async () => {
    const service = new FeesService();
    await service.listFees(TENANT_ID, {}, 1, 100);
    const second = await service.listFees(TENANT_ID, {}, 1, 100);

    expect(second.data).toHaveLength(1);
    const [secondFee] = second.data;
    expect(secondFee.feeMonth).toBe(expectedCurrentLabel());
  });
});
