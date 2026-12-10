/**
 * lib/utils/grading.ts
 *
 * Canonical Unified Grading Scale for EduPilot (BISE / PCTB standard).
 * Used across /exams, /marks, /result ledger, and Report Cards.
 *
 * Scale:
 * - >= 90%        : A+
 * - >= 80% & < 90%: A
 * - >= 70% & < 80%: B
 * - >= 60% & < 70%: C
 * - >= 50% & < 60%: D
 * - < 50%         : F
 */

export function calculateGrade(percentage: number | string | undefined | null): string {
  if (percentage === undefined || percentage === null) return "-";
  const p = Number(percentage);
  if (isNaN(p) || p < 0) return "-";

  if (p >= 90) return "A+";
  if (p >= 80) return "A";
  if (p >= 70) return "B";
  if (p >= 60) return "C";
  if (p >= 50) return "D";
  return "F";
}

export function getGradeBadgeClasses(grade: string): string {
  switch (grade) {
    case "A+":
      return "bg-emerald-100 text-emerald-800 border-emerald-300";
    case "A":
      return "bg-green-100 text-green-800 border-green-300";
    case "B":
      return "bg-blue-100 text-blue-800 border-blue-300";
    case "C":
      return "bg-amber-100 text-amber-800 border-amber-300";
    case "D":
      return "bg-orange-100 text-orange-800 border-orange-300";
    case "F":
      return "bg-red-100 text-red-800 border-red-300";
    default:
      return "bg-gray-100 text-gray-700 border-gray-200";
  }
}

/**
 * Grade-point mapping for GPA (transcripts, Top 10 #5).
 *
 * International standard 4.0 GPA scale, confirmed by the school owner
 * 8 Dec 2026 ("jo international standard hy"). The app's grades are
 * A+ / A / B / C / D / F (BISE bands in calculateGrade above); their
 * points follow the standard College Board 4.0 mapping (A = 4.0, not 3.5).
 * +/- variants are included defensively (the standard defines them) in
 * case a +/- grade ever arrives from an import; the app never produces
 * them. Each subject counts equally (no credit-hour weighting in the app).
 */
export const GRADE_POINT_SCALE: Record<string, number> = {
  "A+": 4.0,
  A: 4.0,
  "A-": 3.7,
  "B+": 3.3,
  B: 3.0,
  "B-": 2.7,
  "C+": 2.3,
  C: 2.0,
  "C-": 1.7,
  "D+": 1.3,
  D: 1.0,
  F: 0.0,
} as const;

/** Grade point for a letter grade, or null when the grade has no mapping (e.g. "-"). */
export function gradeToGradePoint(grade: string | undefined | null): number | null {
  if (!grade) return null;
  const point = GRADE_POINT_SCALE[grade.trim().toUpperCase()];
  return typeof point === "number" ? point : null;
}

/** GPA = mean of grade points, rounded to 2 decimals. Returns null when no grade points. */
export function calculateGpa(gradePoints: (number | null | undefined)[]): number | null {
  const points = gradePoints.filter((p): p is number => typeof p === "number" && !Number.isNaN(p));
  if (points.length === 0) return null;
  const mean = points.reduce((sum, p) => sum + p, 0) / points.length;
  return Math.round(mean * 100) / 100;
}

/**
 * GPA for a list of subject letter grades (mean of their grade points,
 * 2dp; null when none grade-pointed). Shared by the /result ledger, the
 * report-card modal and the A4 PDF so every surface shows the same GPA
 * for the same marks (Top 10 #5 / F5).
 */
export function calculateGpaForGrades(grades: (string | undefined | null)[]): number | null {
  return calculateGpa(grades.map((g) => gradeToGradePoint(g)));
}

