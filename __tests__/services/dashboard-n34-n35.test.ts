/**
 * N34 + N35 — Dashboard Student Distribution and Weekly Attendance Trend.
 *
 * 3 Dec audit fixtures (tenant: Government High School Sahiwal):
 * - 49 students: Class 1-A 14, 1-B 15, 1-C 15, Class 2: 4, Class 10: 1.
 * - N34: Dashboard first load showed "Class 1-A 15 / 1-C 14", later loads
 *   "A 14 / C 15"; Classes page said A 14, B 15, C 15 throughout.
 * - N35: Weekly Attendance Trend plotted 100% (dot at 100 on 12-03;
 *   Average/Highest/Lowest all 100%) while Today Attendance was 29%
 *   (14 of 49 marked, all present).
 *
 * Also guards the B28 merge into this branch: lib/aggregations/shared-metrics.ts
 * must contain BOTH the B28 per-date revenue logic and the N26 fee-totals logic.
 */

import {
  computeAttendanceTrend,
  computeClassDistribution,
  computeDailyCollected,
} from "@/lib/aggregations/shared-metrics";
import { DashboardService } from "@/services/dashboard.service";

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

const TENANT_ID = "test-tenant-n34-n35";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

/** The 3 Dec audit roster: 49 students, Class 1 A14 / B15 / C15. */
function auditRoster(): any[] {
  const students: any[] = [];
  const add = (id: string, classGrade: string, section: string) =>
    students.push({ id, tenantId: TENANT_ID, fullName: `Student ${id}`, rollNumber: id, classGrade, section, status: "active" });
  for (let i = 1; i <= 14; i++) add(`1a_${i}`, "Class 1", "A");
  for (let i = 1; i <= 15; i++) add(`1b_${i}`, "Class 1", "B");
  for (let i = 1; i <= 15; i++) add(`1c_${i}`, "Class 1", "C");
  for (let i = 1; i <= 4; i++) add(`2_${i}`, "Class 2", "A");
  add("10_1", "Class 10", "A");
  return students;
}

async function seedAuditFixture() {
  const db = getDb();
  db.clear();
  for (const s of auditRoster()) {
    await db.collection("students").doc(s.id).set(s);
  }
  // 2026-12-02: full day, all 49 present. 2026-12-03: only Class 1-A
  // marked (14 present, 35 unmarked) — the audit's 29% day.
  for (const s of auditRoster()) {
    await db.collection("attendance").doc(`att_1202_${s.id}`).set({
      tenantId: TENANT_ID, studentId: s.id, date: "2026-12-02", status: "present",
    });
  }
  for (let i = 1; i <= 14; i++) {
    await db.collection("attendance").doc(`att_1203_1a_${i}`).set({
      tenantId: TENANT_ID, studentId: `1a_${i}`, date: "2026-12-03", status: "present",
    });
  }
}

describe("N34 — computeClassDistribution matches the Classes page", () => {
  it("counts the audit roster as A 14 / B 15 / C 15, Class 2: 4, Class 10: 1", () => {
    expect(computeClassDistribution(auditRoster())).toEqual([
      { name: "Class 1 - Section B", value: 15 },
      { name: "Class 1 - Section C", value: 15 },
      { name: "Class 1 - Section A", value: 14 },
      { name: "Class 2 - Section A", value: 4 },
      { name: "Class 10 - Section A", value: 1 },
    ]);
  });

  it("is deterministic: tied counts keep the same order for every input order", () => {
    const roster = auditRoster();
    const expected = computeClassDistribution(roster);
    // Fixed permutations: reversed, rotated, and a seeded shuffle.
    const reversed = [...roster].reverse();
    const rotated = [...roster.slice(17), ...roster.slice(0, 17)];
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const shuffled = [...roster];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    for (const input of [reversed, rotated, shuffled]) {
      expect(computeClassDistribution(input)).toEqual(expected);
    }
  });

  it("does NOT use the sectionName fallback the Classes page lacks", () => {
    // A doc with no top-level section but sectionName "C": the Classes
    // page (mapped entity: cleanSectionName(doc.section || "A")) counts
    // it in A. The Dashboard must agree, not invent a C count.
    const students = [
      { classGrade: "Class 1", sectionName: "C" },
      { classGrade: "Class 1", section: "C" },
    ];
    expect(computeClassDistribution(students)).toEqual([
      { name: "Class 1 - Section A", value: 1 },
      { name: "Class 1 - Section C", value: 1 },
    ]);
  });

  it("buckets a student with no class as Unassigned, never as Class 10", () => {
    expect(computeClassDistribution([{ section: "A" }])).toEqual([
      { name: "Unassigned - Section A", value: 1 },
    ]);
  });

  it("sums to the roster size", () => {
    const dist = computeClassDistribution(auditRoster());
    expect(dist.reduce((a, e) => a + e.value, 0)).toBe(49);
  });
});

describe("N35 — computeAttendanceTrend uses the enrolled denominator", () => {
  const fourteenPresentDec3 = Array.from({ length: 14 }, (_, i) => ({
    date: "2026-12-03", status: "present", studentId: `1a_${i + 1}`,
  }));

  it("plots the audit day as 29%, not 100%, when 14 of 49 are marked present", () => {
    const result = computeAttendanceTrend(fourteenPresentDec3, "2026-12-03", 49);
    expect(result.markedTrendSeries).toHaveLength(1);
    expect(result.markedTrendSeries[0].date).toBe("2026-12-03");
    expect(result.markedTrendSeries[0].percentage).toBe(29);
    expect(result.markedTrendSeries[0].percent).toBe(29);
    expect(result.attendanceStats).toEqual({ avg: 29, highest: 29, lowest: 29, markedDaysCount: 1 });
  });

  it("agrees with the Today KPI on a multi-day window", () => {
    const records = [
      ...auditRoster().map((s) => ({ date: "2026-12-02", status: "present", studentId: s.id })),
      ...fourteenPresentDec3,
    ];
    const result = computeAttendanceTrend(records, "2026-12-03", 49);
    expect(result.markedTrendSeries.map((p) => [p.date, p.percentage])).toEqual([
      ["2026-12-02", 100],
      ["2026-12-03", 29],
    ]);
    expect(result.attendanceStats.avg).toBe(65); // round((100 + 29) / 2)
    expect(result.attendanceStats.highest).toBe(100);
    expect(result.attendanceStats.lowest).toBe(29);
    expect(result.attendanceStats.markedDaysCount).toBe(2);
    // Unmarked days stay "no data", never 0%.
    const unmarked = result.calendarSlots.filter((s) => !s.marked);
    expect(unmarked).toHaveLength(5);
    for (const slot of unmarked) expect(slot.percentage).toBeNull();
  });

  it("keeps the legacy marked-only math when enrolment is not supplied", () => {
    // 14P + 1L + 1A of 16 marked = 94% — the pre-N35 behaviour the
    // Phase 17/18 suites pin down. Callers that know enrolment must pass it.
    const records = [
      ...Array(14).fill({ date: "2026-11-19", status: "Present" }),
      { date: "2026-11-19", status: "Late" },
      { date: "2026-11-19", status: "Absent" },
    ];
    const result = computeAttendanceTrend(records, "2026-11-19");
    expect(result.markedTrendSeries).toHaveLength(1);
    expect(result.markedTrendSeries[0].percentage).toBe(94);
  });
});

describe("N34 + N35 — DashboardService end to end on the audit fixture", () => {
  it("returns the Classes-page distribution and a 29% trend for 3 Dec", async () => {
    await seedAuditFixture();
    const stats = await new DashboardService().getDashboardData(TENANT_ID, "2026-12-03");

    expect(stats.classDistribution).toEqual([
      { name: "Class 1 - Section B", value: 15 },
      { name: "Class 1 - Section C", value: 15 },
      { name: "Class 1 - Section A", value: 14 },
      { name: "Class 2 - Section A", value: 4 },
      { name: "Class 10 - Section A", value: 1 },
    ]);
    expect(stats.todayAttendance.percentage).toBe(29);
    expect(stats.todayAttendance.present).toBe(14);
    expect(stats.todayAttendance.totalStudents).toBe(49);
    const today = (stats.markedTrendSeries as any[]).find((p) => p.date === "2026-12-03");
    expect(today.percentage).toBe(29);
    expect(stats.attendanceStats.avg).toBe(65);
    expect(stats.attendanceStats.highest).toBe(100);
    expect(stats.attendanceStats.lowest).toBe(29);
    expect(stats.attendanceStats.markedDaysCount).toBe(2);
  });
});

describe("B28 merge guard — per-date revenue logic survived the N26 merge", () => {
  it("groups collected amounts by payment day and the bars add up to Collected", () => {
    const records = [
      { status: "paid", amount: 5000, amountPaid: 5000, paidAt: "2026-11-22T10:00:00.000Z", createdAt: "2026-11-20T10:00:00.000Z" },
      { status: "paid", amount: 5000, amountPaid: 5000, paidAt: "2026-11-23T10:00:00.000Z", createdAt: "2026-11-20T10:00:00.000Z" },
      { status: "pending", amount: 5000, amountPaid: 0, createdAt: "2026-11-22T10:00:00.000Z" },
    ];
    expect(computeDailyCollected(records)).toEqual([
      { date: "11-22", fullDate: "2026-11-22", revenue: 5000 },
      { date: "11-23", fullDate: "2026-11-23", revenue: 5000 },
    ]);
    const total = computeDailyCollected(records).reduce((a, p) => a + p.revenue, 0);
    expect(total).toBe(10000);
  });

  it("prefers paidAt over createdAt and skips records with no usable date", () => {
    expect(
      computeDailyCollected([
        { status: "paid", amount: 5000, amountPaid: 5000, paidAt: "2026-11-22T10:00:00.000Z", createdAt: "2026-11-20T10:00:00.000Z" },
      ])
    ).toEqual([{ date: "11-22", fullDate: "2026-11-22", revenue: 5000 }]);
    expect(computeDailyCollected([{ status: "pending", amount: 5000, amountPaid: 0 }])).toEqual([]);
  });
});
