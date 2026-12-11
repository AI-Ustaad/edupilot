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
