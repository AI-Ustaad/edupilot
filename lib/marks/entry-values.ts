// lib/marks/entry-values.ts
// Shared stored-mark lookup for the Marks Entry and Exams ledger pages.
//
// Pure read: returns the stored mark matching a student + term + subject,
// or undefined when nothing is stored. There is NO canonical fallback —
// when no stored mark exists the caller shows "" (empty), never an
// invented obtained value. A mark is matched only by studentId, the
// student's own roll number, or the student's own full name; a mark
// belonging to another student is never attributed to this one.
import { canonicalizeSubject, normalizeTerm } from "@/lib/utils/formatClassLabel";

export type StoredMarkRow = {
  studentId?: string;
  studentName?: string;
  rollNumber?: string | number;
  term?: string;
  examType?: string;
  subject?: string;
  marksObtained?: number;
  obtainedMarks?: number;
  totalMarks?: number;
};

export type StoredMarkLookup = {
  studentId: string;
  rollNumber?: string | number;
  fullName?: string;
  term: string;
  subject: string;
};

export function findStoredMark(
  marks: StoredMarkRow[] | undefined | null,
  lookup: StoredMarkLookup
): StoredMarkRow | undefined {
  const rows = Array.isArray(marks) ? marks : [];
  const targetTerm = normalizeTerm(lookup.term);
  const targetSub = canonicalizeSubject(lookup.subject).toLowerCase();
  return rows.find((m) => {
    const matchStudent =
      m.studentId === lookup.studentId ||
      (Boolean(lookup.rollNumber) &&
        String(m.rollNumber) === String(lookup.rollNumber)) ||
      (Boolean(lookup.fullName) &&
        Boolean(m.studentName) &&
        m.studentName!.toLowerCase() === lookup.fullName!.toLowerCase());
    const matchTerm = normalizeTerm(m.term || m.examType) === targetTerm;
    const matchSub =
      canonicalizeSubject(m.subject).toLowerCase() === targetSub;
    return matchStudent && matchTerm && matchSub;
  });
}

export function storedMarkValue(
  mark: StoredMarkRow | undefined,
  field: "obtained" | "total"
): string {
  if (!mark) return "";
  if (field === "obtained") {
    const val =
      mark.marksObtained !== undefined
        ? mark.marksObtained
        : mark.obtainedMarks;
    return val !== undefined && val !== null ? String(val) : "";
  }
  const val = mark.totalMarks !== undefined ? mark.totalMarks : 100;
  return String(val);
}
