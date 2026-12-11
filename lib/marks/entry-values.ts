// lib/marks/entry-values.ts
// Shared stored-mark lookup for the Marks Entry and Exams ledger pages.
//
// Pure read: returns the stored mark matching a student + term + subject,
// or undefined when nothing is stored. There is NO canonical fallback —
// when no stored mark exists the caller shows "" (empty), never an
// invented obtained value. A mark is matched only by studentId, the
// student's own roll number, or the student's own full name; a mark
// belonging to another student is never attributed to this one.
//
// Duplicate stored docs for the same student+term+subject (a legacy
// random-id doc beside the deterministic doc saveMark upserts) must not
// make /exams and Marks Entry disagree: the old rows.find() returned
// whichever duplicate happened to come first in the array, so the value
// shown depended on fetch order/cache. Selection is now deterministic
// and order-independent, mirroring dedupeMarksBySubjectAndTerm:
//   1. strongest identity match wins (exact studentId > roll number >
//      full name) — the doc saveMark maintains is keyed by studentId;
//   2. within the same strength, the most recently updated doc wins
//      (updatedAt, then createdAt);
//   3. remaining ties break on document id, so every reader of the same
//      stored marks picks the same row. Nothing is rewritten or deleted.
import { canonicalizeSubject, normalizeTerm } from "@/lib/utils/formatClassLabel";

export type StoredMarkRow = {
  id?: string;
  studentId?: string;
  studentName?: string;
  rollNumber?: string | number;
  term?: string;
  examType?: string;
  subject?: string;
  marksObtained?: number;
  obtainedMarks?: number;
  totalMarks?: number;
  updatedAt?: string | number | Date | { _seconds?: number; toDate?: () => Date };
  createdAt?: string | number | Date | { _seconds?: number; toDate?: () => Date };
};

export type StoredMarkLookup = {
  studentId: string;
  rollNumber?: string | number;
  fullName?: string;
  term: string;
  subject: string;
};

function markTimestamp(value: StoredMarkRow["updatedAt"]): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
  }
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value._seconds === "number") return value._seconds * 1000;
  return Number.NEGATIVE_INFINITY;
}

export function findStoredMark(
  marks: StoredMarkRow[] | undefined | null,
  lookup: StoredMarkLookup
): StoredMarkRow | undefined {
  const rows = Array.isArray(marks) ? marks : [];
  const targetTerm = normalizeTerm(lookup.term);
  const targetSub = canonicalizeSubject(lookup.subject).toLowerCase();

  let best: StoredMarkRow | undefined;
  let bestStrength = -1;
  let bestRecency = Number.NEGATIVE_INFINITY;

  for (const m of rows) {
    if (!m) continue;
    if (normalizeTerm(m.term || m.examType) !== targetTerm) continue;
    if (canonicalizeSubject(m.subject).toLowerCase() !== targetSub) continue;

    const strength =
      m.studentId === lookup.studentId
        ? 3
        : Boolean(lookup.rollNumber) &&
            m.rollNumber !== undefined &&
            m.rollNumber !== null &&
            String(m.rollNumber) === String(lookup.rollNumber)
          ? 2
          : Boolean(lookup.fullName) &&
              Boolean(m.studentName) &&
              m.studentName!.toLowerCase() === lookup.fullName!.toLowerCase()
            ? 1
            : 0;
    if (strength === 0) continue;

    const recency = Math.max(
      markTimestamp(m.updatedAt),
      markTimestamp(m.createdAt)
    );
    const wins =
      !best ||
      strength > bestStrength ||
      (strength === bestStrength && recency > bestRecency) ||
      (strength === bestStrength &&
        recency === bestRecency &&
        String(m.id ?? "") < String(best.id ?? ""));
    if (wins) {
      best = m;
      bestStrength = strength;
      bestRecency = recency;
    }
  }

  return best;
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
