import {
  computeEarlyWarnings,
  DEFAULT_EARLY_WARNING_THRESHOLDS,
} from "@/services/early-warning.service";

// Boundary rules (non-negotiable):
// - attendance exactly AT the threshold is NOT flagged (strictly below only)
// - a fee due TODAY is NOT flagged (strictly before today only)
// - a marks drop exactly EQUAL to the threshold is NOT flagged (strictly above only)
// - a student with no data is never flagged

const TODAY = "2026-12-08";

function attendanceRecords(studentId: string, present: number, absent: number) {
  const records: any[] = [];
  for (let i = 0; i < present; i++) {
    records.push({ studentId, date: `2026-12-${String(i + 1).padStart(2, "0")}`, status: "Present" });
  }
  for (let i = 0; i < absent; i++) {
    records.push({ studentId, date: `2026-11-${String(10 + i).padStart(2, "0")}`, status: "Absent" });
  }
  return records;
}

const baseStudent = { id: "s1", fullName: "Ali Ahmed", classGrade: "Class 1" };

describe("computeEarlyWarnings — boundary rules", () => {
  it("flags attendance strictly below the threshold", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: attendanceRecords("s1", 5, 3), // 62.5% < 75%
      fees: [],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(1);
    expect(flags[0].reasons).toContain("low-attendance");
    expect(flags[0].attendanceRate).toBeCloseTo(62.5);
  });

  it("does NOT flag attendance exactly at the threshold (75%)", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: attendanceRecords("s1", 6, 2), // exactly 75%
      fees: [],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("does NOT flag attendance with fewer marked days than the minimum, even at 0%", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: attendanceRecords("s1", 0, 4), // 0% but only 4 marked days (< 5)
      fees: [],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("ignores Leave/Holiday records and attendance outside the 30-day window", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [
        ...attendanceRecords("s1", 6, 2), // exactly 75% inside the window
        { studentId: "s1", date: "2026-12-03", status: "Leave" },
        { studentId: "s1", date: "2026-12-04", status: "Holiday" },
        { studentId: "s1", date: "2026-10-01", status: "Absent" }, // outside window
      ],
      fees: [],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("flags an overdue fee with an outstanding balance", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [
        { studentId: "s1", status: "unpaid", dueDate: "2026-12-01", totalAmount: 5000, paidAmount: 0 },
      ],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(1);
    expect(flags[0].reasons).toContain("fee-overdue");
    expect(flags[0].overdueAmount).toBe(5000);
  });

  it("does NOT flag a fee due today", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [
        { studentId: "s1", status: "unpaid", dueDate: TODAY, totalAmount: 5000, paidAmount: 0 },
      ],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("does NOT flag a paid fee or a fee with zero outstanding", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [
        { studentId: "s1", status: "paid", dueDate: "2026-11-01", totalAmount: 5000, amountPaid: 5000 },
        { studentId: "s1", status: "unpaid", dueDate: "2026-11-01", totalAmount: 5000, paidAmount: 5000 },
      ],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("flags a marks drop strictly above the threshold", () => {
    const marks = [
      { studentId: "s1", term: "Mid Term", subject: "Math", totalMarks: 100, marksObtained: 90 },
      { studentId: "s1", term: "Final Term", subject: "Math", totalMarks: 100, marksObtained: 70 },
    ];
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [],
      marks,
      currentTerm: "Final Term",
      previousTerm: "Mid Term",
      today: TODAY,
    });
    expect(flags).toHaveLength(1);
    expect(flags[0].reasons).toContain("marks-drop");
    expect(flags[0].marksDrop).toBeCloseTo(20);
  });

  it("does NOT flag a marks drop exactly equal to the threshold (15 pts)", () => {
    const marks = [
      { studentId: "s1", term: "Mid Term", subject: "Math", totalMarks: 100, marksObtained: 90 },
      { studentId: "s1", term: "Final Term", subject: "Math", totalMarks: 100, marksObtained: 75 },
    ];
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [],
      marks,
      currentTerm: "Final Term",
      previousTerm: "Mid Term",
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("does NOT flag a marks drop when either term is missing", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [],
      marks: [{ studentId: "s1", term: "Final Term", subject: "Math", totalMarks: 100, marksObtained: 40 }],
      currentTerm: "Final Term",
      previousTerm: "Mid Term",
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("never flags a student with no data at all", () => {
    const flags = computeEarlyWarnings({
      students: [baseStudent],
      attendance: [],
      fees: [],
      marks: [],
      currentTerm: "Final Term",
      previousTerm: "Mid Term",
      today: TODAY,
    });
    expect(flags).toHaveLength(0);
  });

  it("combines reasons and sorts the most urgent first", () => {
    const flags = computeEarlyWarnings({
      students: [
        baseStudent,
        { id: "s2", fullName: "Bilal Khan", classGrade: "Class 2" },
      ],
      attendance: attendanceRecords("s1", 5, 3),
      fees: [
        { studentId: "s1", status: "unpaid", dueDate: "2026-12-01", totalAmount: 5000, paidAmount: 0 },
        { studentId: "s2", status: "unpaid", dueDate: "2026-12-01", totalAmount: 5000, paidAmount: 0 },
      ],
      marks: [],
      today: TODAY,
    });
    expect(flags).toHaveLength(2);
    // s1 has two reasons, so it sorts first.
    expect(flags[0].studentId).toBe("s1");
    expect(flags[0].reasons).toHaveLength(2);
    expect(flags[1].studentId).toBe("s2");
  });

  it("defaults are 75% attendance, 5 min days, 15pt drop, 30-day window", () => {
    expect(DEFAULT_EARLY_WARNING_THRESHOLDS).toEqual({
      attendanceBelow: 75,
      minMarkedDays: 5,
      marksDropPct: 15,
      windowDays: 30,
    });
  });
});
