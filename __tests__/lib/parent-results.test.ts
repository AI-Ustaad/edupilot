// Parent results summary — dedupe + term/overall GPA (Phase B polish item 1).
// GPA reuses the canonical scale in lib/utils/grading.ts (A+ 4.0, A 4.0,
// A- 3.7, B+ 3.3, B 3.0, B- 2.7, C+ 2.3, C 2.0, C- 1.7, D+ 1.3, D 1.0, F 0.0),
// the same one the admin result ledger uses.
import { summarizeParentResults } from "@/lib/utils/parentResults";

describe("summarizeParentResults dedupe", () => {
  it("collapses the same term/subject stored three times into one row", () => {
    const summary = summarizeParentResults([
      // saveSkills() placeholder doc (random id, 0/0) created before marks.
      { id: "rand1", subject: "English", term: "Final Exams", marksObtained: 0, totalMarks: 0, percentage: 0, grade: "", updatedAt: "2026-11-01T00:00:00Z" },
      // Legacy variant spellings of the same term/subject.
      { id: "rand2", subject: "english", term: "Final", marksObtained: 80, totalMarks: 100, percentage: 80, grade: "A", updatedAt: "2026-11-02T00:00:00Z" },
      // Deterministic saveMark() doc, most recent.
      { id: "stu_FinalExams_English", subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, percentage: 88, grade: "A", updatedAt: "2026-11-03T00:00:00Z" },
    ]);
    expect(summary.terms).toHaveLength(1);
    expect(summary.terms[0].subjects).toHaveLength(1);
    expect(summary.terms[0].subjects[0]).toMatchObject({ subject: "English", marksObtained: 88, grade: "A" });
    expect(summary.results).toHaveLength(1);
  });

  it("canonicalises subject aliases before deduping (Science = General Science)", () => {
    const summary = summarizeParentResults([
      { id: "a", subject: "Science", term: "1st Term", marksObtained: 70, totalMarks: 100, percentage: 70, updatedAt: "2026-10-01T00:00:00Z" },
      { id: "b", subject: "General Science", term: "1st Term", marksObtained: 75, totalMarks: 100, percentage: 75, updatedAt: "2026-10-02T00:00:00Z" },
    ]);
    expect(summary.terms[0].subjects).toHaveLength(1);
    expect(summary.terms[0].subjects[0]).toMatchObject({ subject: "General Science", marksObtained: 75 });
  });

  it("a real mark beats a newer 0/0 skills placeholder", () => {
    const summary = summarizeParentResults([
      { id: "real", subject: "Urdu", term: "Final Exams", marksObtained: 60, totalMarks: 100, percentage: 60, updatedAt: "2026-11-01T00:00:00Z" },
      { id: "placeholder", subject: "Urdu", term: "Final Exams", marksObtained: 0, totalMarks: 0, percentage: 0, grade: "", updatedAt: "2026-11-05T00:00:00Z" },
    ]);
    expect(summary.terms[0].subjects[0].marksObtained).toBe(60);
  });

  it("preserves genuinely distinct terms and academic years", () => {
    const summary = summarizeParentResults([
      { id: "1", subject: "English", term: "1st Term", academicYear: "2026-2027", marksObtained: 88, totalMarks: 100, percentage: 88 },
      { id: "2", subject: "English", term: "2nd Term", academicYear: "2026-2027", marksObtained: 90, totalMarks: 100, percentage: 90 },
      { id: "3", subject: "English", term: "Final Exams", academicYear: "2026-2027", marksObtained: 92, totalMarks: 100, percentage: 92 },
      { id: "4", subject: "English", term: "Final Exams", academicYear: "2025-2026", marksObtained: 70, totalMarks: 100, percentage: 70 },
    ]);
    expect(summary.terms.map((t) => `${t.academicYear}|${t.term}`)).toEqual([
      "2025-2026|Final Exams",
      "2026-2027|1st Term",
      "2026-2027|2nd Term",
      "2026-2027|Final Exams",
    ]);
    expect(summary.results).toHaveLength(4);
  });

  it("ignores deleted and empty input", () => {
    expect(summarizeParentResults([])).toEqual({ terms: [], overallGpa: null, totalObtained: 0, totalMax: 0, results: [] });
    expect(summarizeParentResults(undefined).overallGpa).toBeNull();
    const summary = summarizeParentResults([
      { id: "x", subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, percentage: 88, deleted: true },
    ]);
    expect(summary.terms).toHaveLength(0);
  });
});

describe("summarizeParentResults GPA", () => {
  it("surfaces term GPA and overall GPA on the canonical scale (admin-matching 3.80)", () => {
    // A, A, A, A, B -> (4+4+4+4+3)/5 = 3.80, as the admin ledger shows.
    const summary = summarizeParentResults([
      { subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, percentage: 88 },
      { subject: "Urdu", term: "Final Exams", marksObtained: 85, totalMarks: 100, percentage: 85 },
      { subject: "Mathematics", term: "Final Exams", marksObtained: 82, totalMarks: 100, percentage: 82 },
      { subject: "Islamiyat", term: "Final Exams", marksObtained: 95, totalMarks: 100, percentage: 95 },
      { subject: "Social Studies", term: "Final Exams", marksObtained: 75, totalMarks: 100, percentage: 75 },
    ]);
    expect(summary.terms[0].gpa).toBe(3.8);
    expect(summary.overallGpa).toBe(3.8);
  });

  it("overall GPA spans terms; each term keeps its own GPA", () => {
    const summary = summarizeParentResults([
      { subject: "English", term: "1st Term", marksObtained: 92, totalMarks: 100, percentage: 92 }, // A+ 4.0
      { subject: "English", term: "Final Exams", marksObtained: 45, totalMarks: 100, percentage: 45 }, // F 0.0
    ]);
    expect(summary.terms.find((t) => t.term === "1st Term")?.gpa).toBe(4);
    expect(summary.terms.find((t) => t.term === "Final Exams")?.gpa).toBe(0);
    expect(summary.overallGpa).toBe(2);
  });

  it("derives grade from percentage like the admin ledger, not a stale stored grade", () => {
    const summary = summarizeParentResults([
      { subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, percentage: 88, grade: "C" },
    ]);
    expect(summary.terms[0].subjects[0].grade).toBe("A");
    expect(summary.overallGpa).toBe(4);
  });

  it("placeholder-only subject shows no grade and no GPA (never a fabricated F)", () => {
    const summary = summarizeParentResults([
      { subject: "English", term: "Final Exams", marksObtained: 0, totalMarks: 0, percentage: 0, grade: "" },
    ]);
    expect(summary.terms[0].subjects[0].grade).toBe("—");
    expect(summary.terms[0].gpa).toBeNull();
    expect(summary.overallGpa).toBeNull();
  });
});
