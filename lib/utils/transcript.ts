/**
 * lib/utils/transcript.ts
 *
 * Pure transcript builder (Top 10 #5). No Firestore, no I/O: given a student
 * and that student's marks it produces the full transcript (per-term blocks
 * with subject grades + grade points, per-term GPA, cumulative GPA, totals).
 *
 * Rules:
 * - Grade comes from the canonical calculateGrade (BISE scale in grading.ts).
 * - Grade points come from GRADE_POINT_SCALE (international standard 4.0
 *   scale in grading.ts, confirmed by the owner 8 Dec 2026).
 * - Each subject counts equally towards GPA (no credit-hour weighting).
 * - Percentage for a subject = stored percentage, else obtained/total.
 * - A term with no grade-pointed subjects has gpa: null (shown as "—").
 * - Overall result is PASS when overall percentage >= 50 (the repo's pass
 *   mark) and no subject is F; otherwise FAIL.
 */
import { calculateGrade, gradeToGradePoint, calculateGpa } from "@/lib/utils/grading";
import { normalizeTerm, canonicalizeSubject } from "@/lib/utils/formatClassLabel";

export interface TranscriptSubjectRow {
  subject: string;
  marksObtained: number;
  totalMarks: number;
  percentage: number;
  grade: string;
  gradePoint: number | null;
}

export interface TranscriptTermBlock {
  term: string;
  subjects: TranscriptSubjectRow[];
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  /** Mean grade point for the term, 2dp, or null when no grade-pointed subject. */
  gpa: number | null;
}

export interface TranscriptStudentInfo {
  studentId: string;
  fullName: string;
  fatherName?: string;
  classGrade?: string;
  section?: string;
  rollNumber?: string | number;
}

export interface Transcript {
  student: TranscriptStudentInfo;
  terms: TranscriptTermBlock[];
  totalObtained: number;
  totalMax: number;
  overallPercentage: number;
  overallGrade: string;
  /** Cumulative GPA across all subjects, 2dp, or null when no grade-pointed subject. */
  cumulativeGpa: number | null;
  passed: boolean;
  generatedAt: string;
}

export interface TranscriptMarkInput {
  subject?: string;
  term?: string;
  examType?: string;
  marksObtained?: number | string;
  obtainedMarks?: number | string;
  totalMarks?: number | string;
  percentage?: number | string;
  grade?: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildTranscript(
  student: TranscriptStudentInfo,
  marks: TranscriptMarkInput[],
  termsFilter?: string[]
): Transcript {
  const wanted = termsFilter?.map((t) => normalizeTerm(t));
  const byTerm = new Map<string, TranscriptSubjectRow[]>();

  const deduped = new Map<string, TranscriptMarkInput>();
  for (const m of marks) {
    const k = `${normalizeTerm(m.term || m.examType || "Final Exams")}|${canonicalizeSubject(m.subject || "Subject").toLowerCase()}`;
    const v = Number(m.marksObtained ?? m.obtainedMarks ?? 0) || 0;
    const prev = deduped.get(k);
    if (!prev || v > (Number(prev.marksObtained ?? prev.obtainedMarks ?? 0) || 0)) deduped.set(k, m);
  }
  for (const m of deduped.values()) {
    const term = normalizeTerm(m.term || m.examType || "Final Exams");
    if (wanted && wanted.length > 0 && !wanted.includes(term)) continue;

    const obtained = Number(m.marksObtained ?? m.obtainedMarks ?? 0) || 0;
    const total = Number(m.totalMarks ?? 0) || 0;
    const percentage =
      m.percentage !== undefined && m.percentage !== null && Number(m.percentage) >= 0
        ? Number(m.percentage)
        : total > 0
          ? (obtained / total) * 100
          : 0;
    const grade = calculateGrade(percentage);
    const row: TranscriptSubjectRow = {
      subject: canonicalizeSubject(m.subject || "Subject"),
      marksObtained: obtained,
      totalMarks: total,
      percentage: round2(percentage),
      grade,
      gradePoint: gradeToGradePoint(grade),
    };
    const list = byTerm.get(term) || [];
    list.push(row);
    byTerm.set(term, list);
  }

  const terms: TranscriptTermBlock[] = Array.from(byTerm.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([term, subjects]) => {
      const sorted = [...subjects].sort((a, b) => a.subject.localeCompare(b.subject));
      const totalObtained = sorted.reduce((s, r) => s + r.marksObtained, 0);
      const totalMax = sorted.reduce((s, r) => s + r.totalMarks, 0);
      const percentage = totalMax > 0 ? (totalObtained / totalMax) * 100 : 0;
      return {
        term,
        subjects: sorted,
        totalObtained,
        totalMax,
        percentage: round2(percentage),
        grade: calculateGrade(percentage),
        gpa: calculateGpa(sorted.map((r) => r.gradePoint)),
      };
    });

  const allRows = terms.flatMap((t) => t.subjects);
  const totalObtained = allRows.reduce((s, r) => s + r.marksObtained, 0);
  const totalMax = allRows.reduce((s, r) => s + r.totalMarks, 0);
  const overallPercentage = totalMax > 0 ? (totalObtained / totalMax) * 100 : 0;
  const passed = overallPercentage >= 50 && !allRows.some((r) => r.grade === "F");

  return {
    student,
    terms,
    totalObtained,
    totalMax,
    overallPercentage: round2(overallPercentage),
    overallGrade: calculateGrade(overallPercentage),
    cumulativeGpa: calculateGpa(allRows.map((r) => r.gradePoint)),
    passed,
    generatedAt: new Date().toISOString(),
  };
}
