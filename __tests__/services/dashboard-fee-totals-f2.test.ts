/**
 * F2 — Dashboard fee totals must be deterministic across loads.
 *
 * Live defect (9 Dec 2026, production main fee5fbf, tenant Government
 * High School Sahiwal): the Dashboard showed Gross Rs 220,000, then
 * Rs 220,213, then Rs 220,911 across loads (Pending 215,000 /
 * 215,213 / 215,911; Collected steady at 5,000), and the Class 1
 * filter showed "44 students • Rs 220,911 total" for 44 students at
 * Rs 5,000 — i.e. Rs 220,000.
 *
 * Root cause: the Dashboard summed EVERY raw fee record for the
 * month — duplicates included, with a prefix-only month match — while
 * the Fees page (listFees -> reconcileTenantFees) dedupes to one
 * record per student+month and deletes the rest. So the Dashboard
 * total was a function of unreconciled raw state, and it moved every
 * time a Fees/Analytics load ran reconcile between two Dashboard
 * loads. Worse, reconcile's survivor pick (`records[0]`, first paid
 * in Firestore order) depended on Firestore's unordered return order,
 * so WHICH duplicate survived — and therefore the total after
 * reconcile — was itself nondeterministic (a Rs 911-pending duplicate
 * surviving instead of the Rs 5,000 record, or vice versa).
 *
 * After the fix there is ONE canonical record set: the shared
 * dedupeFeeRecordsByStudentMonth (paid preferred, then the canonical
 * `fee_<student>_<month>` doc, then most recent, then lowest id —
 * a total order, so the winner never depends on Firestore order) is
 * used by the Dashboard AND by reconcile's survivor pick, and all
 * three total paths (Dashboard, Fees page, Analytics) filter months
 * by the same canonical "Month YYYY" rule. The Dashboard therefore
 * reports the same totals before and after any reconcile run, in any
 * Firestore return order.
 *
 * Fixture (mirrors the live numbers): 49 students (44 in Class 1,
 * 5 in Class 2), one December 2026 record each — 1 paid (Rs 5,000
 * collected) + 48 pending — so the correct December figures are
 * Collected 5,000 / Pending 240,000 / Gross 245,000, Class 1 row
 * 220,000. The raw set also carries the live-style anomalies:
 *  - a duplicate December record for a pending student with a
 *    Rs 911 due (the live 220,911 delta);
 *  - a stale pending duplicate of the PAID student's record, with a
 *    bare "December" month (the live 220,213-style delta is the same
 *    class: a duplicate's small due counted twice);
 *  - two legacy-id December records for one student (no canonical
 *    doc id), so the survivor is decided by recency, not by
 *    Firestore order;
 *  - a December 2025 record (same month name, prior year) that the
 *    old prefix-only filter counted in December 2026.
 */

import { DashboardService } from "@/services/dashboard.service";
import { FeesService } from "@/services/fees.service";
import {
  computeFeeSummary,
  dedupeFeeRecordsByStudentMonth,
  filterFeesByMonth,
  pickCanonicalFeeRecord,
} from "@/lib/aggregations/shared-metrics";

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

const TENANT_ID = "test-tenant-f2";
const MONTH = "December 2026";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

interface SeedFee {
  id: string;
  studentId: string;
  studentName: string;
  classGrade: string;
  section: string;
  feeMonth: string;
  amount: number;
  amountPaid: number;
  amountDue: number;
  status: string;
  createdAt: string;
}

function baseFee(studentId: string, classGrade: string, paid: boolean): SeedFee {
  const n = studentId.replace("student_", "");
  return {
    id: `fee_${studentId}_dec2026`,
    studentId,
    studentName: `Student ${n}`,
    classGrade,
    section: "A",
    feeMonth: MONTH,
    amount: 5000,
    amountPaid: paid ? 5000 : 0,
    amountDue: paid ? 0 : 5000,
    status: paid ? "paid" : "pending",
    createdAt: "2026-12-01T10:00:00.000Z",
  };
}

async function seedStudents(): Promise<void> {
  const db = getDb();
  for (let i = 1; i <= 49; i++) {
    await db.collection("students").doc(`student_${i}`).set({
      id: `student_${i}`,
      tenantId: TENANT_ID,
      fullName: `Student ${i}`,
      rollNumber: `${i}`,
      classGrade: i <= 44 ? "Class 1" : "Class 2",
      section: "A",
      status: "active",
      monthlyFee: 5000,
    });
  }
}

function buildFees(): SeedFee[] {
  // One canonical December record per student, except student_3 (who
  // holds two legacy-id records instead — see below). student_1 paid.
  const fees: SeedFee[] = [];
  for (let i = 1; i <= 49; i++) {
    if (i === 3) continue;
    fees.push(baseFee(`student_${i}`, i <= 44 ? "Class 1" : "Class 2", i === 1));
  }

  // Anomaly A — duplicate December record for pending student_2 with
  // a Rs 911 due. Newer than the canonical record, so only the
  // canonical-doc-id rule (not recency) keeps the Rs 5,000 record.
  fees.push({
    id: "fee_legacy_dup_a",
    studentId: "student_2",
    studentName: "Student 2",
    classGrade: "Class 1",
    section: "A",
    feeMonth: MONTH,
    amount: 5000,
    amountPaid: 0,
    amountDue: 911,
    status: "pending",
    createdAt: "2026-12-02T10:00:00.000Z",
  });

  // Anomaly B — stale pending duplicate of the PAID student_1 record,
  // with a bare "December" month (no year). The paid record must win.
  fees.push({
    id: "fee_legacy_dup_b",
    studentId: "student_1",
    studentName: "Student 1",
    classGrade: "Class 1",
    section: "A",
    feeMonth: "December",
    amount: 5000,
    amountPaid: 0,
    amountDue: 5000,
    status: "Pending",
    createdAt: "2026-12-03T10:00:00.000Z",
  });

  // Anomaly C — student_3 holds TWO legacy-id December records and no
  // canonical one. The newer (Dec 5, Rs 5,000 due) must win over the
  // older (Dec 1, Rs 911 due) regardless of Firestore return order.
  fees.push({
    id: "fee_legacy_c_newer",
    studentId: "student_3",
    studentName: "Student 3",
    classGrade: "Class 1",
    section: "A",
    feeMonth: MONTH,
    amount: 5000,
    amountPaid: 0,
    amountDue: 5000,
    status: "pending",
    createdAt: "2026-12-05T10:00:00.000Z",
  });
  fees.push({
    id: "fee_legacy_c_older",
    studentId: "student_3",
    studentName: "Student 3",
    classGrade: "Class 1",
    section: "A",
    feeMonth: MONTH,
    amount: 5000,
    amountPaid: 0,
    amountDue: 911,
    status: "pending",
    createdAt: "2026-12-01T10:00:00.000Z",
  });

  // Anomaly D — a December 2025 record for student_4 (who also has a
  // December 2026 record). Same month name, prior year: it must never
  // count in December 2026.
  fees.push({
    id: "fee_student_4_dec2025",
    studentId: "student_4",
    studentName: "Student 4",
    classGrade: "Class 1",
    section: "A",
    feeMonth: "December 2025",
    amount: 5000,
    amountPaid: 0,
    amountDue: 5000,
    status: "pending",
    createdAt: "2026-12-01T10:00:00.000Z",
  });

  // A November 2026 record for student_5 (other month, must be excluded).
  fees.push({
    id: "fee_student_5_nov2026",
    studentId: "student_5",
    studentName: "Student 5",
    classGrade: "Class 1",
    section: "A",
    feeMonth: "November 2026",
    amount: 5000,
    amountPaid: 0,
    amountDue: 5000,
    status: "pending",
    createdAt: "2026-11-20T10:00:00.000Z",
  });

  return fees;
}

async function seedFixture(order: "forward" | "reverse"): Promise<void> {
  const db = getDb();
  db.clear();
  await seedStudents();
  const fees = buildFees();
  const ordered = order === "forward" ? fees : [...fees].reverse();
  for (const f of ordered) {
    await db.collection("fees").doc(f.id).set({ ...f, tenantId: TENANT_ID });
  }
}

function assertCanonicalDecemberTotals(stats: any): void {
  // The correct December figures: 49 records, 1 paid, 48 pending.
  expect(stats.feeMonth.periodLabel).toBe("December 2026");
  expect(stats.feeMonth.collected).toBe(5000);
  expect(stats.feeMonth.pending).toBe(240000);
  expect(stats.feeMonth.total).toBe(245000);
  expect(stats.revenue).toBe(5000);
  expect(stats.feeMonth.collected + stats.feeMonth.pending).toBe(stats.feeMonth.total);

  // Class 1: 44 students x Rs 5,000 — the live "44 students" figure.
  const class1 = (stats.classFeeSummary as any[]).find((c) => c.class === "Class 1");
  expect(class1).toBeDefined();
  expect(class1.collected).toBe(5000);
  expect(class1.pending).toBe(215000);
  expect(class1.total).toBe(220000);

  // Class rows sum to the headline totals.
  const collected = (stats.classFeeSummary as any[]).reduce((a, c) => a + (c.collected || 0), 0);
  const pending = (stats.classFeeSummary as any[]).reduce((a, c) => a + (c.pending || 0), 0);
  const total = (stats.classFeeSummary as any[]).reduce((a, c) => a + (c.total || 0), 0);
  expect(collected).toBe(stats.feeMonth.collected);
  expect(pending).toBe(stats.feeMonth.pending);
  expect(total).toBe(stats.feeMonth.total);

  // Exactly one recent payment (the single paid record), not a duplicate.
  expect(stats.recentPayments).toHaveLength(1);
  expect(stats.recentPayments[0].amountPaid).toBe(5000);
}

describe("F2 — canonical fee-record dedupe (shared-metrics)", () => {
  it("picks the paid record over a pending duplicate", () => {
    const paid = baseFee("student_1", "Class 1", true);
    const stale = {
      id: "fee_legacy_dup_b",
      studentId: "student_1",
      feeMonth: "December",
      amount: 5000,
      amountPaid: 0,
      amountDue: 5000,
      status: "Pending",
      createdAt: "2026-12-03T10:00:00.000Z",
    };
    expect(pickCanonicalFeeRecord([stale as any, paid as any])?.id).toBe(paid.id);
    expect(pickCanonicalFeeRecord([paid as any, stale as any])?.id).toBe(paid.id);
  });

  it("picks the canonical doc over a newer legacy duplicate", () => {
    const canonical = baseFee("student_2", "Class 1", false);
    const newerDup = {
      id: "fee_legacy_dup_a",
      studentId: "student_2",
      feeMonth: MONTH,
      amount: 5000,
      amountPaid: 0,
      amountDue: 911,
      status: "pending",
      createdAt: "2026-12-02T10:00:00.000Z",
    };
    expect(pickCanonicalFeeRecord([newerDup as any, canonical as any])?.id).toBe(canonical.id);
    expect(pickCanonicalFeeRecord([canonical as any, newerDup as any])?.id).toBe(canonical.id);
  });

  it("picks the most recent record when no canonical doc exists, independent of order", () => {
    const newer = {
      id: "fee_legacy_c_newer",
      studentId: "student_3",
      feeMonth: MONTH,
      amount: 5000,
      amountPaid: 0,
      amountDue: 5000,
      status: "pending",
      createdAt: "2026-12-05T10:00:00.000Z",
    };
    const older = {
      id: "fee_legacy_c_older",
      studentId: "student_3",
      feeMonth: MONTH,
      amount: 5000,
      amountPaid: 0,
      amountDue: 911,
      status: "pending",
      createdAt: "2026-12-01T10:00:00.000Z",
    };
    expect(pickCanonicalFeeRecord([older as any, newer as any])?.id).toBe(newer.id);
    expect(pickCanonicalFeeRecord([newer as any, older as any])?.id).toBe(newer.id);
  });

  it("dedupes a mixed set to one record per student+month, preserving first-seen order", () => {
    const fees = buildFees();
    const deduped = dedupeFeeRecordsByStudentMonth(fees);
    // 49 December-2026 winners (student_3's pair collapses to one) +
    // the December-2025 record + the November-2026 record, each their
    // own student+month group.
    expect(deduped).toHaveLength(51);
    const student3 = deduped.filter((f: any) => f.studentId === "student_3");
    expect(student3).toHaveLength(1);
    expect(student3[0].id).toBe("fee_legacy_c_newer");
    // The December 2025 record is a different month, so it survives
    // dedupe (the month filter, not dedupe, excludes it from December).
    expect(deduped.some((f: any) => f.id === "fee_student_4_dec2025")).toBe(true);
    const summary = computeFeeSummary(
      filterFeesByMonth(deduped, MONTH).filter((f: any) => f.feeMonth !== "November 2026")
    );
    expect(summary.totalRecords).toBe(49);
    expect(summary.totalCollected).toBe(5000);
    expect(summary.totalPending).toBe(240000);
    expect(summary.grossTotal).toBe(245000);
  });

  it("filterFeesByMonth excludes a prior-year same-month record but keeps a bare month", () => {
    const records = [
      { feeMonth: "December 2026", amount: 5000 },
      { feeMonth: "December 2025", amount: 5000 },
      { feeMonth: "December", amount: 5000 },
      { feeMonth: "November 2026", amount: 5000 },
      { amount: 5000 },
    ];
    const december = filterFeesByMonth(records, "December 2026");
    expect(december).toHaveLength(3);
    expect(december.map((r: any) => r.feeMonth)).toEqual(["December 2026", "December", undefined]);
  });
});

describe("F2 — Dashboard totals are deterministic across loads", () => {
  it("reports the canonical December figures with the fixture seeded forward", async () => {
    await seedFixture("forward");
    const stats = await new DashboardService().getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(stats);
  });

  it("reports the IDENTICAL figures with the fixture seeded in reverse order", async () => {
    await seedFixture("reverse");
    const stats = await new DashboardService().getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(stats);
  });

  it("totals do not move when a Fees-page load reconciles between two Dashboard loads", async () => {
    await seedFixture("forward");
    const dashboard = new DashboardService();
    const before = await dashboard.getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(before);

    // A Fees-page load runs reconcileTenantFees (dedupes + heals +
    // seeds). Freeze the clock in December 2026 so the auto-seed
    // targets the fixture month (same pattern as phase18).
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 9));
    try {
      await new FeesService().listFees(TENANT_ID, {}, 1, 100);
    } finally {
      jest.useRealTimers();
    }

    const after = await dashboard.getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(after);
    expect(after.feeMonth).toEqual(before.feeMonth);
    expect(after.classFeeSummary).toEqual(before.classFeeSummary);
  });

  it("totals do not move when reconcile runs with the fixture seeded in reverse order", async () => {
    await seedFixture("reverse");
    const dashboard = new DashboardService();
    const before = await dashboard.getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(before);

    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 9));
    try {
      await new FeesService().listFees(TENANT_ID, {}, 1, 100);
    } finally {
      jest.useRealTimers();
    }

    const after = await dashboard.getDashboardData(TENANT_ID, "2026-12-09");
    assertCanonicalDecemberTotals(after);
    expect(after.feeMonth).toEqual(before.feeMonth);
    expect(after.classFeeSummary).toEqual(before.classFeeSummary);
  });
});
