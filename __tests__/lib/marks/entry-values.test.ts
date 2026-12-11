// T1-followup: the stored-mark lookup shared by the Marks Entry and
// Exams ledger pages. No canonical fallback: when no stored mark exists
// the lookup returns undefined and the page shows "" — never an invented
// obtained value. Also: a mark is never attributed to a student it does
// not belong to (the old roll-103 catch-all is gone).
import { findStoredMark, storedMarkValue } from "@/lib/marks/entry-values";

const FINAL_EXAMS_MARK = {
  id: "m1",
  studentId: "student-103",
  studentName: "Imran Haider",
  rollNumber: 103,
  subject: "Mathematics",
  marksObtained: 90,
  totalMarks: 100,
  term: "Final Exams",
};

describe("findStoredMark [T1-followup]", () => {
  test("empty store returns undefined — the entry form stays blank", () => {
    expect(
      findStoredMark([], {
        studentId: "student-1",
        term: "Final Exams",
        subject: "Mathematics",
      })
    ).toBeUndefined();
  });

  test("finds a stored mark by studentId", () => {
    const found = findStoredMark([FINAL_EXAMS_MARK], {
      studentId: "student-103",
      term: "Final Exams",
      subject: "Mathematics",
    });
    expect(found).toBe(FINAL_EXAMS_MARK);
    expect(storedMarkValue(found, "obtained")).toBe("90");
    expect(storedMarkValue(found, "total")).toBe("100");
  });

  test("finds a stored mark by roll number when studentId differs", () => {
    const found = findStoredMark([FINAL_EXAMS_MARK], {
      studentId: "student-other-id",
      rollNumber: 103,
      term: "Final Exams",
      subject: "Mathematics",
    });
    expect(found).toBe(FINAL_EXAMS_MARK);
  });

  test("finds a stored mark by full name (case-insensitive) when studentId differs", () => {
    const found = findStoredMark([FINAL_EXAMS_MARK], {
      studentId: "student-other-id",
      fullName: "imran haider",
      term: "Final Exams",
      subject: "Mathematics",
    });
    expect(found).toBe(FINAL_EXAMS_MARK);
  });

  test("a roll-103 mark is NOT attributed to a different student", () => {
    // Regression: the old matcher had `(m.rollNumber === 103)` as a
    // standalone clause, so ANY student's form was pre-filled with the
    // roll-103 student's marks.
    expect(
      findStoredMark([FINAL_EXAMS_MARK], {
        studentId: "student-7",
        rollNumber: 7,
        fullName: "Ada Lovelace",
        term: "Final Exams",
        subject: "Mathematics",
      })
    ).toBeUndefined();
  });

  test("term mismatch returns undefined (term isolation preserved)", () => {
    expect(
      findStoredMark([FINAL_EXAMS_MARK], {
        studentId: "student-103",
        term: "1st Term",
        subject: "Mathematics",
      })
    ).toBeUndefined();
  });

  test("subject mismatch returns undefined", () => {
    expect(
      findStoredMark([FINAL_EXAMS_MARK], {
        studentId: "student-103",
        term: "Final Exams",
        subject: "English",
      })
    ).toBeUndefined();
  });

  test("legacy obtainedMarks field is honoured and a missing total defaults to 100", () => {
    const legacy = {
      id: "m2",
      studentId: "student-9",
      subject: "English",
      obtainedMarks: 80,
      term: "1st Term",
    };
    const found = findStoredMark([legacy], {
      studentId: "student-9",
      term: "1st Term",
      subject: "English",
    });
    expect(found).toBe(legacy);
    expect(storedMarkValue(found, "obtained")).toBe("80");
    expect(storedMarkValue(found, "total")).toBe("100");
  });

  test("storedMarkValue returns empty string when no obtained value is stored", () => {
    expect(storedMarkValue(undefined, "obtained")).toBe("");
    expect(
      storedMarkValue(
        { studentId: "s", subject: "English", term: "1st Term" },
        "obtained"
      )
    ).toBe("");
  });
});

describe("findStoredMark duplicate stored docs [Item 2]", () => {
  // /exams showed 80 while Marks Entry showed 75 for the same
  // student/subject/term: two stored docs matched and rows.find()
  // returned whichever came first. Selection must be deterministic and
  // identical for both pages regardless of array order.
  const lookup = {
    studentId: "student-1",
    rollNumber: 2,
    fullName: "Ayaan Shah",
    term: "1st Term",
    subject: "English",
  };

  test("exact studentId doc beats a legacy roll/name-only duplicate, any order", () => {
    const exact = {
      id: "student-1_1stTerm_English",
      studentId: "student-1",
      studentName: "Ayaan Shah",
      rollNumber: 2,
      subject: "English",
      marksObtained: 75,
      totalMarks: 100,
      term: "1st Term",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const legacy = {
      id: "legacy-random-id",
      studentId: "some-old-id",
      studentName: "Ayaan Shah",
      rollNumber: 2,
      subject: "English",
      marksObtained: 80,
      totalMarks: 100,
      term: "1st Term",
      updatedAt: "2026-12-10T00:00:00.000Z",
    };
    expect(findStoredMark([legacy, exact], lookup)).toBe(exact);
    expect(findStoredMark([exact, legacy], lookup)).toBe(exact);
  });

  test("among exact duplicates the most recently updated wins, any order", () => {
    const older = {
      id: "a-doc",
      studentId: "student-1",
      subject: "English",
      marksObtained: 80,
      term: "1st Term",
      updatedAt: "2026-11-01T00:00:00.000Z",
    };
    const newer = {
      id: "z-doc",
      studentId: "student-1",
      subject: "English",
      marksObtained: 75,
      term: "1st Term",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    expect(findStoredMark([older, newer], lookup)).toBe(newer);
    expect(findStoredMark([newer, older], lookup)).toBe(newer);
  });

  test("full ties break deterministically on document id", () => {
    const a = { id: "a-doc", studentId: "student-1", subject: "English", marksObtained: 80, term: "1st Term" };
    const b = { id: "b-doc", studentId: "student-1", subject: "English", marksObtained: 75, term: "1st Term" };
    expect(findStoredMark([a, b], lookup)).toBe(a);
    expect(findStoredMark([b, a], lookup)).toBe(a);
  });
});
