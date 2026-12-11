/**
 * lib/utils/parentResults.ts
 *
 * Pure summariser for the parent results view (Phase B polish, item 1).
 * No Firestore, no I/O: given one child's stored marks it returns
 * deduplicated marks grouped by term, a GPA per term, and an overall GPA.
 *
 * Why dedupe is needed: the parent route used to return raw
 * MarksRepository.findByStudent() rows. The same term+subject can exist as
 * several documents — e.g. saveSkills() creates a random-ID placeholder doc
 * (0/0 marks) when skills are saved before marks, and the later saveMark()
 * upserts the deterministic `${studentId}_${term}_${subject}` doc, leaving
 * both; legacy docs may also carry variant term spellings ("Final" vs
 * "Final Exams") or subject aliases ("Science" vs "General Science") that
 * normalise to the same term+subject. The admin ledger masks this by
 * filtering to one term; the parent view showed every copy.
 *
 * Dedupe key = academic year (when stored) + normalised term + canonical
 * subject, so genuinely distinct terms — and the same term in different
 * academic years — are all preserved. Within a duplicate set the winner is
 * a real mark (totalMarks > 0) over a 0/0 placeholder, then the most
 * recently updated record.
 *
 * Grades/GPA reuse the canonical scale in lib/utils/grading.ts (the same
 * calculateGrade + calculateGpaForGrades the admin result ledger and
 * transcripts use), so parent and admin see the same GPA for the same marks.
 */
import { calculateGrade, calculateGpaForGrades } from "@/lib/utils/grading";
import { normalizeTerm, canonicalizeSubject } from "@/lib/utils/formatClassLabel";
import { normalizeAcademicYearName } from "@/lib/utils/academic-year";

export interface ParentResultMarkInput {
  id?: string;
  subject?: string;
  term?: string;
  examType?: string;
  academicYear?: string;
  marksObtained?: number | string;
  obtainedMarks?: number | string;
  totalMarks?: number | string;
  percentage?: number | string;
  grade?: string;
  updatedAt?: string | Date;
  createdAt?: string | Date;
  deleted?: boolean;
}

export interface ParentResultSubject {
  id: string;
  subject: string;
  marksObtained: number;
  totalMarks: number;
  /** 2dp, or null when the record carries no usable percentage. */
  percentage: number | null;
  grade: string;
}

export interface ParentResultTerm {
  term: string;
  /** Normalised academic year name, or null for legacy marks without one. */
  academicYear: string | null;
  subjects: ParentResultSubject[];
  totalObtained: number;
  totalMax: number;
  /** Mean grade point for the term, 2dp, or null when nothing is grade-pointed. */
  gpa: number | null;
}

export interface ParentResultsSummary {
  terms: ParentResultTerm[];
  /** GPA across every deduplicated subject in every term, 2dp or null. */
  overallGpa: number | null;
  /** Flat deduplicated marks (back-compat shape for existing consumers). */
  results: (ParentResultSubject & { term: string; academicYear: string | null })[];
}

const TERM_ORDER: Record<string, number> = { "1st Term": 0, "2nd Term": 1, "Final Exams": 2 };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function timestamp(value: string | Date | undefined): number {
  if (!value) return 0;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

/** Higher wins when duplicate records collide. */
function winnerScore(m: ParentResultMarkInput): [number, number, number] {
  return [
    Number(m.totalMarks) > 0 ? 1 : 0,
    timestamp(m.updatedAt),
    timestamp(m.createdAt),
  ];
}

function beats(candidate: ParentResultMarkInput, current: ParentResultMarkInput): boolean {
  const a = winnerScore(candidate);
  const b = winnerScore(current);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function toSubject(m: ParentResultMarkInput): ParentResultSubject {
  const marksObtained = Number(m.marksObtained ?? m.obtainedMarks ?? 0) || 0;
  const totalMarks = Number(m.totalMarks ?? 0) || 0;
  const storedPct =
    m.percentage !== undefined && m.percentage !== null && m.percentage !== ""
      ? Number(m.percentage)
      : NaN;
  const percentage = !Number.isNaN(storedPct) && storedPct >= 0 && totalMarks > 0
    ? round2(storedPct)
    : totalMarks > 0
      ? round2((marksObtained / totalMarks) * 100)
      : null;
  // Same derivation as the admin ledger / transcript: grade from percentage.
  // A 0/0 placeholder with no stored grade shows "—", never a fabricated F,
  // and is excluded from GPA (gradeToGradePoint("—") is null).
  const grade = percentage !== null ? calculateGrade(percentage) : (m.grade?.trim() || "—");
  return {
    id: m.id || "",
    subject: canonicalizeSubject(m.subject || "Subject"),
    marksObtained,
    totalMarks,
    percentage,
    grade,
  };
}

export function summarizeParentResults(
  marks: ParentResultMarkInput[] | undefined | null
): ParentResultsSummary {
  const deduped = new Map<string, { mark: ParentResultMarkInput; term: string; academicYear: string | null }>();

  for (const m of marks || []) {
    if (!m || m.deleted) continue;
    const term = normalizeTerm(m.term || m.examType || "Final Exams");
    const academicYear = m.academicYear ? normalizeAcademicYearName(m.academicYear) : null;
    const subject = canonicalizeSubject(m.subject || "Subject");
    const key = `${academicYear ?? ""}|${term}|${subject.toLowerCase()}`;
    const existing = deduped.get(key);
    if (!existing || beats(m, existing.mark)) {
      deduped.set(key, { mark: m, term, academicYear });
    }
  }

  const byTerm = new Map<string, ParentResultTerm>();
  for (const { mark, term, academicYear } of deduped.values()) {
    const key = `${academicYear ?? ""}|${term}`;
    let block = byTerm.get(key);
    if (!block) {
      block = { term, academicYear, subjects: [], totalObtained: 0, totalMax: 0, gpa: null };
      byTerm.set(key, block);
    }
    block.subjects.push(toSubject(mark));
  }

  const terms = Array.from(byTerm.values())
    .map((block) => {
      const subjects = [...block.subjects].sort((a, b) => a.subject.localeCompare(b.subject));
      return {
        ...block,
        subjects,
        totalObtained: subjects.reduce((s, r) => s + r.marksObtained, 0),
        totalMax: subjects.reduce((s, r) => s + r.totalMarks, 0),
        gpa: calculateGpaForGrades(subjects.map((r) => r.grade)),
      };
    })
    .sort((a, b) => {
      const yearCmp = (a.academicYear ?? "").localeCompare(b.academicYear ?? "");
      if (yearCmp !== 0) return yearCmp;
      const orderCmp = (TERM_ORDER[a.term] ?? 99) - (TERM_ORDER[b.term] ?? 99);
      return orderCmp !== 0 ? orderCmp : a.term.localeCompare(b.term);
    });

  const allSubjects = terms.flatMap((t) => t.subjects);
  return {
    terms,
    overallGpa: calculateGpaForGrades(allSubjects.map((r) => r.grade)),
    results: terms.flatMap((t) =>
      t.subjects.map((s) => ({ ...s, term: t.term, academicYear: t.academicYear }))
    ),
  };
}
