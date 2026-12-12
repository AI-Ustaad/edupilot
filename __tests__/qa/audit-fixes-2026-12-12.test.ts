// 12 Dec 2026 full audit — regression tests for the code fixes:
//  1. Syllabus class filter options order (Class 1 first, TEST last)
//  2. Fees/Payroll current-month defaults (no hardcoded November 2026)
//  3. Dashboard attendance trend date normalisation (ISO datetime /
//     DD-MM-YYYY / Timestamp records must plot, not vanish)
//  4. Super Admin menu hidden from tenant admins
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";
import {
  currentMonthLabel,
  monthOptions,
  monthOptionsDescending,
} from "@/lib/utils/billingMonth";
import {
  computeAttendanceTrend,
  normalizeAttendanceDate,
} from "@/lib/aggregations/shared-metrics";
import { getFilteredMenu } from "@/lib/config/menu.config";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";

describe("extractUniqueClasses — syllabus filter order", () => {
  it("numeric classes ascending from Class 1, TEST class last, any input order", () => {
    const rows = [
      { classGrade: "Class 9", sectionName: "A" },
      { classGrade: "TEST Class", sectionName: "A" },
      { classGrade: "Class 10", sectionName: "B" },
      { classGrade: "Class 1", sectionName: "A" },
      { classGrade: "Class 1", sectionName: "B" },
      { classGrade: "2", sectionName: "A" },
      { classGrade: "Grade 3", sectionName: "C" },
    ];
    expect(extractUniqueClasses(rows)).toEqual([
      "Class 1",
      "Class 2",
      "Class 3",
      "Class 9",
      "Class 10",
      "Class TEST Class",
    ]);
  });

  it("full canonical matrix 1-10 + TEST starts at Class 1", () => {
    const rows: any[] = [];
    for (let c = 10; c >= 1; c--) {
      for (const s of ["C", "B", "A"]) rows.push({ classGrade: `Class ${c}`, sectionName: s });
    }
    rows.unshift({ classGrade: "TEST Class", sectionName: "A" });
    const labels = extractUniqueClasses(rows);
    expect(labels[0]).toBe("Class 1");
    expect(labels[9]).toBe("Class 10");
    expect(labels[10]).toBe("Class TEST Class");
    expect(labels).toHaveLength(11);
  });
});

describe("billingMonth — current-month defaults", () => {
  it("December 2026 on 12 Dec 2026 (Asia/Karachi)", () => {
    expect(currentMonthLabel(new Date("2026-12-12T08:00:00Z"))).toBe("December 2026");
  });

  it("rolls into January 2027 (old fixed list broke here)", () => {
    expect(currentMonthLabel(new Date("2027-01-05T08:00:00Z"))).toBe("January 2027");
    expect(monthOptions(new Date("2027-01-05T08:00:00Z"))).toContain("January 2027");
  });

  it("tenant timezone wins at the month boundary", () => {
    // 2026-12-31 20:00 UTC is already 2027-01-01 01:00 in Karachi.
    expect(currentMonthLabel(new Date("2026-12-31T20:00:00Z"))).toBe("January 2027");
  });

  it("options include past and future months around today", () => {
    const opts = monthOptions(new Date("2026-12-12T08:00:00Z"));
    expect(opts).toContain("December 2025");
    expect(opts).toContain("December 2026");
    expect(opts).toContain("December 2027");
    const desc = monthOptionsDescending(new Date("2026-12-12T08:00:00Z"));
    expect(desc[0]).toBe("January 2027");
    expect(desc).toContain("December 2026");
    expect(desc).toContain("November 2026");
  });
});

describe("normalizeAttendanceDate + trend matching", () => {
  it("normalises stored variants to YYYY-MM-DD", () => {
    expect(normalizeAttendanceDate("2026-12-07")).toBe("2026-12-07");
    expect(normalizeAttendanceDate("2026-12-07T00:00:00.000Z")).toBe("2026-12-07");
    expect(normalizeAttendanceDate("07-12-2026")).toBe("2026-12-07");
    expect(normalizeAttendanceDate("07/12/2026")).toBe("2026-12-07");
    expect(
      normalizeAttendanceDate({ _seconds: Date.UTC(2026, 11, 7) / 1000, _nanoseconds: 0 })
    ).toBe("2026-12-07");
    expect(normalizeAttendanceDate({ toDate: () => new Date(Date.UTC(2026, 11, 7)) })).toBe(
      "2026-12-07"
    );
    expect(normalizeAttendanceDate("")).toBe("");
    expect(normalizeAttendanceDate(null)).toBe("");
    expect(normalizeAttendanceDate("not-a-date")).toBe("");
  });

  it("marked days plot even when stored as ISO datetime / DD-MM-YYYY", () => {
    const records = [
      { date: "2026-12-07T00:00:00.000Z", status: "present" },
      { date: "08-12-2026", status: "present" },
      { date: "2026-12-09", status: "present" },
      { date: { _seconds: Date.UTC(2026, 11, 10) / 1000 }, status: "present" },
      { date: "2026-12-11", status: "present" },
    ];
    const { markedTrendSeries, attendanceStats } = computeAttendanceTrend(
      records,
      "2026-12-12",
      49
    );
    expect(markedTrendSeries.map((p) => p.date)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(attendanceStats.markedDaysCount).toBe(5);
    // 1 present of 49 enrolled = 2% per N35 enrolled denominator.
    expect(markedTrendSeries[0].percentage).toBe(2);
  });

  it("genuinely unmarked window stays empty (nothing invented)", () => {
    const { markedTrendSeries, attendanceStats } = computeAttendanceTrend(
      [],
      "2026-12-12",
      49
    );
    expect(markedTrendSeries).toHaveLength(0);
    expect(attendanceStats.markedDaysCount).toBe(0);
  });
});

describe("Super Admin menu visibility", () => {
  const pathsFor = (role: string, perms: string[]) =>
    getFilteredMenu(role, perms, {}).flatMap((g) => g.items.map((i) => i.path));

  it("tenant admin does not see /super-admin items", () => {
    const paths = pathsFor("admin", ROLE_PERMISSIONS.admin);
    expect(paths).not.toContain("/super-admin/analytics");
    expect(paths).not.toContain("/super-admin/telemetry");
  });

  it("principal / schoolAdmin do not see /super-admin items", () => {
    for (const role of ["principal", "schoolAdmin"]) {
      const paths = pathsFor(role, ROLE_PERMISSIONS.admin);
      expect(paths.some((p) => p.startsWith("/super-admin"))).toBe(false);
    }
  });

  it("superAdmin still sees /super-admin items", () => {
    const paths = pathsFor("superAdmin", ROLE_PERMISSIONS.admin);
    expect(paths).toContain("/super-admin/analytics");
    expect(paths).toContain("/super-admin/telemetry");
  });
});
