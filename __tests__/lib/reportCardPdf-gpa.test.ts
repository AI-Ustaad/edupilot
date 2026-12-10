// F5 — GPA on the A4 report card PDF and the /result page (Top 10 #5).
//
// Live verification (9 Dec 2026, production main fee5fbf) found the Exam
// Results page (/result) showing percentage + letter grade only — no GPA
// value anywhere — and the A4 PDF it downloads had no GPA either. The
// GPA scale and computation already existed (lib/utils/grading.ts,
// lib/utils/transcript.ts); they were never wired into this flow.
// These tests FAIL on the pre-fix code path (no GPA text in the PDF,
// no GPA column/modal value on the /result page).
import fs from "fs";
import path from "path";
import { buildStudentReportCardDoc } from "@/lib/utils/reportCardPdf";

const ROOT = process.cwd();

function pdfText(doc: ReturnType<typeof buildStudentReportCardDoc>): string {
  // jsPDF raw output is a string; literal text appears with escaped
  // parentheses, so assert on "GPA" and the numeric value separately.
  return doc.output();
}

const MOCK_ALL_A = {
  studentId: "student_ahmed_1",
  studentName: "Ahmed Shah",
  rollNumber: "1",
  classGrade: "Class 1",
  section: "A",
  term: "Final Exams",
  marks: [
    { subject: "English", marksObtained: 88, totalMarks: 100, percentage: 88, grade: "A" },
    { subject: "Mathematics", marksObtained: 92, totalMarks: 100, percentage: 92, grade: "A+" },
    { subject: "Science", marksObtained: 77, totalMarks: 100, percentage: 77, grade: "B" },
  ],
  totalObtained: 257,
  totalMax: 300,
  percentage: "85.67",
  grade: "A",
};

describe("report card PDF shows GPA (F5)", () => {
  it("prints the GPA from the subject grades on the 4.0 scale", () => {
    // A (4.0) + A+ (4.0) + B (3.0) = 11.0 / 3 = 3.67
    const doc = buildStudentReportCardDoc(MOCK_ALL_A, {
      schoolName: "Government High School Sahiwal",
    });
    const text = pdfText(doc);
    expect(text).toContain("GPA");
    expect(text).toContain("3.67");
  });

  it("computes grades from marks when a subject grade is missing", () => {
    const doc = buildStudentReportCardDoc(
      {
        ...MOCK_ALL_A,
        marks: [
          { subject: "English", marksObtained: 95, totalMarks: 100 },
          { subject: "Mathematics", marksObtained: 45, totalMarks: 100 },
        ],
        totalObtained: 140,
        totalMax: 200,
        percentage: "70",
        grade: "B",
      },
      { schoolName: "Government High School Sahiwal" }
    );
    // A+ (4.0) + F (0.0) = 2.00
    expect(pdfText(doc)).toContain("GPA");
    expect(pdfText(doc)).toContain("2.00");
  });

  it("still renders a GPA line (—) for a student with no marks", () => {
    const doc = buildStudentReportCardDoc(
      {
        ...MOCK_ALL_A,
        marks: [],
        totalObtained: 0,
        totalMax: 0,
        percentage: "—",
        grade: "—",
      },
      { schoolName: "Government High School Sahiwal" }
    );
    expect(pdfText(doc)).toContain("GPA");
    expect(doc.internal.pages.length).toBeGreaterThanOrEqual(1);
  });

  it("honours an explicitly supplied GPA instead of recomputing", () => {
    const doc = buildStudentReportCardDoc(
      { ...MOCK_ALL_A, gpa: 3.5 },
      { schoolName: "Government High School Sahiwal" }
    );
    expect(pdfText(doc)).toContain("3.50");
  });
});

describe("/result page shows GPA (F5)", () => {
  it("ledger table and report-card modal render a GPA value", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "app/(protected)/result/page.tsx"),
      "utf8"
    );
    // Shared helper — the ledger, modal and PDF must agree on one GPA.
    expect(src).toContain("calculateGpaForGrades");
    // Ledger column.
    expect(src).toContain(">GPA<");
    // Report-card modal info grid.
    expect(src).toContain("GPA (4.0 scale)");
  });
});
