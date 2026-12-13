// Item 5 (live check): Student 360 attendance percentage.
// Definition (existing, unchanged): (Present + Late) / marked records.
// No records -> null, never an invented 100%.
import { computeStudentAttendanceStats } from "@/lib/attendance/student-attendance";

describe("computeStudentAttendanceStats [Item 5]", () => {
  test("16 present of 17 marked = 94% (earlier-audit shape)", () => {
    const records = [
      ...Array.from({ length: 16 }, () => ({ status: "Present" })),
      { status: "Absent" },
    ];
    expect(computeStudentAttendanceStats(records)).toEqual({
      present: 16,
      absent: 1,
      late: 0,
      marked: 17,
      percentage: 94,
    });
  });

  test("Late counts as attended, matching the existing definition", () => {
    expect(
      computeStudentAttendanceStats([
        { status: "Present" },
        { status: "Late" },
        { status: "Absent" },
      ])
    ).toEqual({ present: 2, absent: 1, late: 1, marked: 3, percentage: 67 });
  });

  test("5x Present = 100% from real records", () => {
    const records = Array.from({ length: 5 }, () => ({ status: "Present" }));
    expect(computeStudentAttendanceStats(records).percentage).toBe(100);
  });

  test("no records -> percentage null, never invented 100%", () => {
    for (const input of [[], undefined, null]) {
      expect(computeStudentAttendanceStats(input as any)).toEqual({
        present: 0,
        absent: 0,
        late: 0,
        marked: 0,
        percentage: null,
      });
    }
  });
});

import { attendancePercentLabel } from "@/lib/attendance/student-attendance";

describe("canonical parent attendance % (13 Dec 2026: dashboard 66.7 vs page 100 5/5)", () => {
  const fivePresent = [
    { status: "Present", date: "2026-12-01" },
    { status: "Present", date: "2026-12-02" },
    { status: "present", date: "2026-12-03" },
    { status: "Present", date: "03-12-2026" }, // duplicate date, other format
    { status: "Present", date: "2026-12-04" },
    { status: "Present", date: "2026-12-05" },
  ];
  test("5 marked days all present = 100% (5/5), duplicate date counted once", () => {
    const s = computeStudentAttendanceStats(fivePresent);
    expect(s).toEqual({ present: 5, absent: 0, late: 0, marked: 5, percentage: 100 });
    expect(attendancePercentLabel(s)).toBe("100% (5/5 marked days)");
  });
  test("Present+Late+Absent = 67% (2/3 marked days)", () => {
    const s = computeStudentAttendanceStats([
      { status: "Present", date: "2026-12-01" },
      { status: "late", date: "2026-12-02" },
      { status: "Absent", date: "2026-12-03" },
    ]);
    expect(s.percentage).toBe(67);
    expect(attendancePercentLabel(s)).toBe("67% (2/3 marked days)");
  });
  test("no records -> labelled no marked days, never invented %", () => {
    expect(attendancePercentLabel(computeStudentAttendanceStats([]))).toBe("— (no marked days)");
  });
});
