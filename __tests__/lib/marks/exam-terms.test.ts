// Item 2 (live check): Teacher Exam Center said "No examination terms
// with recorded marks yet" although marks existed in /exams and Marks
// Entry. The grouping must list every term with recorded marks and never
// drop a stored mark for a missing legacy class/section.
import { groupExamTerms } from "@/lib/marks/exam-terms";

describe("groupExamTerms [Item 2]", () => {
  test("no marks -> no rows (honest empty state)", () => {
    expect(groupExamTerms([])).toEqual([]);
    expect(groupExamTerms(undefined)).toEqual([]);
    expect(groupExamTerms(null)).toEqual([]);
  });

  test("groups recorded marks by term + class + section with real counts", () => {
    const rows = groupExamTerms([
      { term: "1st Term", classGrade: "Class 1", section: "A", subject: "English", studentId: "s1" },
      { term: "1st Term", classGrade: "1", section: "Section A", subject: "English", studentId: "s2" },
      { term: "1st Term", classGrade: "Class 1", section: "A", subject: "Urdu", studentId: "s1" },
      { term: "Final Exams", classGrade: "Class 1", section: "A", subject: "English", studentId: "s1" },
    ]);
    expect(rows).toHaveLength(2);
    const first = rows.find((r) => r.term === "1st Term")!;
    expect(first.classGrade).toBe("Class 1");
    expect(first.section).toBe("A");
    expect(first.subjectCount).toBe(2);
    expect(first.studentCount).toBe(2);
    expect(first.count).toBe("2 Subjects • 2 Students Recorded");
  });

  test("a mark missing section/classGrade is still listed, not dropped", () => {
    const rows = groupExamTerms([
      { term: "1st Term", subject: "English", studentId: "s1" },
      { examType: "1st Term", classGrade: "Class 1", subject: "Urdu", studentId: "s2" },
    ]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.term === "1st Term")).toBe(true);
    expect(rows.reduce((n, r) => n + r.studentCount, 0)).toBe(2);
    // No invented class/section label for the legacy row.
    expect(rows.some((r) => r.classGrade === "" && r.section === "")).toBe(true);
  });

  test("legacy term-less marks count as Final Exams, as the ledger treats them", () => {
    const rows = groupExamTerms([
      { classGrade: "Class 1", section: "A", subject: "English", studentId: "s1" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].term).toBe("Final Exams");
  });

  test("duplicate stored docs do not inflate subject/student counts", () => {
    const dup = { term: "1st Term", classGrade: "Class 1", section: "A", subject: "English", studentId: "s1" };
    const rows = groupExamTerms([dup, { ...dup }, { ...dup }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].subjectCount).toBe(1);
    expect(rows[0].studentCount).toBe(1);
    expect(rows[0].count).toBe("1 Subject • 1 Student Recorded");
  });
});
