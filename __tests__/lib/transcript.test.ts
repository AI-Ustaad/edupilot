// Transcripts + GPA — pure builder tests (Top 10 #5).
// The GPA scale is the international standard 4.0 mapping (A+ 4.0 / A 4.0 /
// B 3.0 / C 2.0 / D 1.0 / F 0.0, +/- variants per the standard) — see
// lib/utils/grading.ts; confirmed by the owner 8 Dec 2026.
import { buildTranscript } from "@/lib/utils/transcript";
import { gradeToGradePoint, calculateGpa, calculateGpaForGrades, GRADE_POINT_SCALE } from "@/lib/utils/grading";

const STUDENT = {
  studentId: "stu-1",
  fullName: "Ahmed Shah",
  fatherName: "Shah",
  classGrade: "Class 1",
  section: "A",
  rollNumber: 1,
};

function marks() {
  return [
    { subject: "English", term: "1st Term", marksObtained: 88, totalMarks: 100, percentage: 88, grade: "A" },
    { subject: "Mathematics", term: "1st Term", marksObtained: 92, totalMarks: 100, percentage: 92, grade: "A+" },
    { subject: "English", term: "Final Exams", marksObtained: 45, totalMarks: 100, percentage: 45, grade: "F" },
  ];
}

describe("gradeToGradePoint / GRADE_POINT_SCALE (international standard 4.0)", () => {
  it("maps the international standard 4.0 scale", () => {
    expect(GRADE_POINT_SCALE).toEqual({ "A+": 4.0, A: 4.0, "A-": 3.7, "B+": 3.3, B: 3.0, "B-": 2.7, "C+": 2.3, C: 2.0, "C-": 1.7, "D+": 1.3, D: 1.0, F: 0.0 });
    expect(gradeToGradePoint("A+")).toBe(4.0);
    expect(gradeToGradePoint("A")).toBe(4.0);
    expect(gradeToGradePoint("A-")).toBe(3.7);
    expect(gradeToGradePoint("B+")).toBe(3.3);
    expect(gradeToGradePoint("B")).toBe(3.0);
    expect(gradeToGradePoint("C")).toBe(2.0);
    expect(gradeToGradePoint("D")).toBe(1.0);
    expect(gradeToGradePoint("F")).toBe(0.0);
  });

  it("returns null for unmapped grades", () => {
    expect(gradeToGradePoint("-")).toBeNull();
    expect(gradeToGradePoint(undefined)).toBeNull();
    expect(gradeToGradePoint("")).toBeNull();
  });

  it("calculateGpa averages and rounds to 2dp; null when empty", () => {
    expect(calculateGpa([4.0, 3.5])).toBe(3.75);
    expect(calculateGpa([4.0, 3.5, 3.0])).toBe(3.5);
    expect(calculateGpa([])).toBeNull();
    expect(calculateGpa([null, undefined])).toBeNull();
  });
});

describe("buildTranscript", () => {
  it("groups by term, grades per subject, and computes term + cumulative GPA", () => {
    const t = buildTranscript(STUDENT, marks());
    expect(t.terms).toHaveLength(2);
    const first = t.terms.find((b) => b.term === "1st Term")!;
    expect(first.subjects).toHaveLength(2);
    expect(first.totalObtained).toBe(180);
    expect(first.totalMax).toBe(200);
    expect(first.percentage).toBe(90);
    expect(first.grade).toBe("A+");
    // (4.0 + 4.0) / 2 = 4.0
    expect(first.gpa).toBe(4.0);
    // Cumulative: (4.0 + 4.0 + 0.0) / 3 = 2.67
    expect(t.cumulativeGpa).toBe(2.67);
    expect(t.overallPercentage).toBe(75);
    expect(t.overallGrade).toBe("B");
  });

  it("derives percentage and grade when only obtained/total are stored", () => {
    const t = buildTranscript(STUDENT, [
      { subject: "Science", term: "Final Exams", marksObtained: 72, totalMarks: 100 },
    ]);
    const row = t.terms[0].subjects[0];
    expect(row.percentage).toBe(72);
    expect(row.grade).toBe("B");
    expect(row.gradePoint).toBe(3.0);
  });

  it("marks FAIL when any subject is F, even if the overall percentage passes", () => {
    const t = buildTranscript(STUDENT, marks());
    expect(t.passed).toBe(false);
  });

  it("passes when overall >= 50 with no F", () => {
    const t = buildTranscript(STUDENT, [
      { subject: "English", term: "1st Term", marksObtained: 60, totalMarks: 100, percentage: 60 },
      { subject: "Mathematics", term: "1st Term", marksObtained: 55, totalMarks: 100, percentage: 55 },
    ]);
    expect(t.passed).toBe(true);
    expect(t.cumulativeGpa).toBe(1.5); // (2.0 + 1.0) / 2
  });

  it("filters to a single term when requested", () => {
    const t = buildTranscript(STUDENT, marks(), ["1st Term"]);
    expect(t.terms).toHaveLength(1);
    expect(t.terms[0].term).toBe("1st Term");
    expect(t.cumulativeGpa).toBe(4.0);
  });

  it("returns empty terms and null GPA for a student with no marks", () => {
    const t = buildTranscript(STUDENT, []);
    expect(t.terms).toHaveLength(0);
    expect(t.cumulativeGpa).toBeNull();
    expect(t.overallPercentage).toBe(0);
    expect(t.passed).toBe(false);
  });
});

describe("calculateGpaForGrades (F5 — shared GPA for /result ledger, modal and A4 PDF)", () => {
  it("averages subject letter grades on the canonical 4.0 scale", () => {
    // Live case: Ahmed Shah, Class 1-A Final Exams, 257/300, 85.67%, Grade A
    // (all subjects A) — the /result ledger previously showed no GPA at all.
    expect(calculateGpaForGrades(["A", "A", "A"])).toBe(4.0);
    expect(calculateGpaForGrades(["A+", "A", "A"])).toBe(4.0);
    expect(calculateGpaForGrades(["A+", "B", "C"])).toBe(3.0); // (4.0 + 3.0 + 2.0) / 3
    expect(calculateGpaForGrades(["A", "B"])).toBe(3.5);
    expect(calculateGpaForGrades(["F", "F"])).toBe(0.0);
  });

  it("returns null when no subject has a grade point", () => {
    expect(calculateGpaForGrades([])).toBeNull();
    expect(calculateGpaForGrades(["—"])).toBeNull();
    expect(calculateGpaForGrades([undefined, null])).toBeNull();
    // Ungrade-pointed entries are skipped, not counted as zero.
    expect(calculateGpaForGrades(["A", "—"])).toBe(4.0);
  });
});
