/**
 * Row 58 (B28 follow-up) — month-scoped Analytics figures.
 *
 * Live defect (6 Dec 2026): the Analytics headline showed the
 * Dashboard's latest-billing-month collected (December 2026 → Rs 0)
 * while the trend spanned ALL payments (one bar, 11-22 = Rs 5,000),
 * so the bars never summed to the headline — and the page showed no
 * labelled Collected / Pending / Records figure at all.
 *
 * After the fix the figures AND the trend scope to one fee month:
 * the default is the latest month with any collection (November 2026
 * on live data: Collected 5,000 / Pending 240,000 / 49 records; one
 * trend bar, 11-22 = 5,000), and a ?month= parameter selects another
 * month present in the data (December-aware: December 2026 gives
 * Collected 0 / Pending 245,000 / 49 records with an empty trend).
 */

import { listFeeMonths, resolveAnalyticsFeeMonth, filterFeesByMonth } from "@/lib/aggregations/shared-metrics";
import { AnalyticsService } from "@/services/analytics.service";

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

const TENANT_ID = "test-tenant-analytics-month";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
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

async function seedStaff(count: number): Promise<void> {
  const db = getDb();
  for (let i = 1; i <= count; i++) {
    await db.collection("staff").doc(`staff_${i}`).set({
      id: `staff_${i}`,
      tenantId: TENANT_ID,
      fullName: `Staff ${i}`,
      role: "Teacher",
      status: "active",
    });
  }
}

async function seedFee(studentId: string, feeMonth: string, status: "paid" | "pending", docSuffix: string, paidAt?: string): Promise<void> {
  const db = getDb();
  const isPaid = status === "paid";
  await db.collection("fees").doc(`fee_${docSuffix}`).set({
    id: `fee_${docSuffix}`,
    tenantId: TENANT_ID,
    studentId,
    studentName: `Student ${studentId.replace("student_", "")}`,
    feeMonth,
    status,
    amount: 5000,
    amountPaid: isPaid ? 5000 : 0,
    amountDue: isPaid ? 0 : 5000,
    paidAt: paidAt || null,
    createdAt: "2026-11-01T09:00:00.000Z",
    classGrade: "Class 1",
    section: "A",
  });
}

async function seedLiveLikeData(): Promise<void> {
  await seedStudents(49);
  await seedStaff(9);
  for (let i = 1; i <= 49; i++) {
    await seedFee(`student_${i}`, "November 2026", i === 1 ? "paid" : "pending", `nov_${i}`, i === 1 ? "2026-11-22T10:30:00.000Z" : undefined);
  }
  for (let i = 1; i <= 49; i++) {
    await seedFee(`student_${i}`, "December 2026", "pending", `dec_${i}`);
  }
}

describe("month helpers (shared-metrics)", () => {
  test("listFeeMonths returns distinct labels newest first", () => {
    expect(
      listFeeMonths([
        { feeMonth: "November 2026" },
        { feeMonth: "December 2026" },
        { feeMonth: "November 2026" },
        { feeMonth: "October 2026" },
      ])
    ).toEqual(["December 2026", "November 2026", "October 2026"]);
  });

  test("listFeeMonths drops unparseable months and empty input gives []", () => {
    expect(listFeeMonths([{ feeMonth: "sometime" }, { feeMonth: "" }, {}])).toEqual([]);
    expect(listFeeMonths([])).toEqual([]);
  });

  test("resolveAnalyticsFeeMonth picks the latest month with a collection", () => {
    const records = [
      { feeMonth: "November 2026", status: "paid", amount: 5000, amountPaid: 5000 },
      { feeMonth: "November 2026", status: "pending", amount: 5000, amountPaid: 0 },
      { feeMonth: "December 2026", status: "pending", amount: 5000, amountPaid: 0 },
    ];
    expect(resolveAnalyticsFeeMonth(records)).toBe("November 2026");
  });

  test("resolveAnalyticsFeeMonth falls back to the latest month when nothing was collected", () => {
    expect(
      resolveAnalyticsFeeMonth([
        { feeMonth: "November 2026", status: "pending", amount: 5000, amountPaid: 0 },
        { feeMonth: "December 2026", status: "pending", amount: 5000, amountPaid: 0 },
      ])
    ).toBe("December 2026");
    expect(resolveAnalyticsFeeMonth([])).toBeNull();
  });

  test("filterFeesByMonth keeps only the selected month", () => {
    const records = [
      { feeMonth: "November 2026", amount: 5000 },
      { feeMonth: "December 2026", amount: 5000 },
      { feeMonth: "November 2026", amount: 5000 },
    ];
    expect(filterFeesByMonth(records, "November 2026")).toHaveLength(2);
    expect(filterFeesByMonth(records, "December 2026")).toHaveLength(1);
    expect(filterFeesByMonth(records, "January 2027")).toHaveLength(0);
  });
});

describe("AnalyticsService.getTenantAnalytics — month scope (live-like data)", () => {
  beforeAll(async () => {
    await seedLiveLikeData();
  });

  test("defaults to the latest month with a collection: November 2026, 5,000 / 240,000 / 49", async () => {
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics(TENANT_ID);
    expect(data.feeMonth).toBe("November 2026");
    expect(data.feeMonths).toEqual(["December 2026", "November 2026"]);
    expect(data.feesCollected).toBe(5000);
    expect(data.feesPending).toBe(240000);
    expect(data.feeRecords).toBe(49);
    expect(data.totalRevenue).toBe(5000);
    expect(data.revenue).toBe(5000);
    expect(data.totalStudents).toBe(49);
    expect(data.totalStaff).toBe(9);
  });

  test("the trend is scoped to the same month, so the bars sum to Collected", async () => {
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics(TENANT_ID);
    expect(data.trend).toEqual([{ date: "11-22", students: 49, revenue: 5000 }]);
    const barsSum = (data.trend || []).reduce((sum: number, p: any) => sum + (p.revenue || 0), 0);
    expect(barsSum).toBe(data.feesCollected);
  });

  test("December 2026 selected: Collected 0 / Pending 245,000 / 49 records, empty trend", async () => {
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics(TENANT_ID, "December 2026");
    expect(data.feeMonth).toBe("December 2026");
    expect(data.feesCollected).toBe(0);
    expect(data.feesPending).toBe(245000);
    expect(data.feeRecords).toBe(49);
    expect(data.totalRevenue).toBe(0);
    expect(data.trend).toEqual([]);
  });

  test("an unknown month falls back to the default instead of an empty month", async () => {
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics(TENANT_ID, "January 2027");
    expect(data.feeMonth).toBe("November 2026");
    expect(data.feesCollected).toBe(5000);
  });
});
