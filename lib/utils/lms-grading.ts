/**
 * lib/utils/lms-grading.ts
 *
 * Pure, unit-testable grading maths for the LMS (Top 10 #6).
 * No Firestore, no services — every function is deterministic.
 *
 * Rules:
 * - Single-answer MCQ: exact match earns full marks, anything else 0.
 * - Multi-answer MCQ: partial credit = marks * (correct picks / total
 *   correct options), minus marks * (wrong picks / total options) as a
 *   penalty for wrong picks; never below 0, rounded to 2dp.
 * - Unanswered = 0 for that question.
 * - Percentage is Math.round'd, matching QuizService's historic behaviour.
 * - Grades come from the canonical BISE scale (lib/utils/grading.ts).
 */

import { calculateGrade } from "@/lib/utils/grading";

export type QuestionType = "single" | "multi";

export interface GradeableQuestion {
  id: string;
  type?: QuestionType;
  marks?: number;
  /** Single: the one correct option. Multi: every correct option. */
  correct: string | string[];
  options?: string[];
}

export interface GradedQuestionResult {
  questionId: string;
  selected: string | string[];
  earned: number;
  max: number;
  /** true = full marks, 'partial' = some credit, false = none. */
  correct: boolean | "partial";
}

export interface AttemptGrade {
  earned: number;
  total: number;
  percentage: number;
  grade: string;
  perQuestion: GradedQuestionResult[];
}

export function questionMaxMarks(q: GradeableQuestion): number {
  const m = q.marks ?? 1;
  return m > 0 ? m : 1;
}

/**
 * Grade one question. `selected` is undefined / empty for unanswered.
 */
export function autoGradeQuestion(
  q: GradeableQuestion,
  selected: string | string[] | undefined | null
): GradedQuestionResult {
  const max = questionMaxMarks(q);
  const type: QuestionType = q.type ?? (Array.isArray(q.correct) ? "multi" : "single");

  if (selected === undefined || selected === null || selected === "" || (Array.isArray(selected) && selected.length === 0)) {
    return { questionId: q.id, selected: selected ?? "", earned: 0, max, correct: false };
  }

  if (type === "single") {
    const picked = Array.isArray(selected) ? selected[0] : selected;
    const isCorrect = picked === q.correct;
    return { questionId: q.id, selected: picked, earned: isCorrect ? max : 0, max, correct: isCorrect };
  }

  // Multi-answer: partial credit with a wrong-pick penalty, floored at 0.
  const correctSet = new Set(Array.isArray(q.correct) ? q.correct : [q.correct]);
  const pickedSet = new Set(Array.isArray(selected) ? selected : [selected]);
  const correctPicked = [...pickedSet].filter((o) => correctSet.has(o)).length;
  const wrongPicked = [...pickedSet].filter((o) => !correctSet.has(o)).length;
  const optionCount = Math.max(q.options?.length ?? correctSet.size, correctSet.size);

  let earned = max * (correctPicked / correctSet.size);
  if (wrongPicked > 0) earned -= max * (wrongPicked / optionCount);
  earned = Math.max(0, Math.round(earned * 100) / 100);

  const correct: boolean | "partial" =
    earned === max ? true : earned > 0 ? "partial" : false;
  return { questionId: q.id, selected: [...pickedSet], earned, max, correct };
}

/**
 * Grade a whole attempt. `answersByQuestionId` maps question id ->
 * the student's selection (string for single, string[] for multi).
 * Questions with no answer score 0.
 */
export function gradeAttempt(
  questions: GradeableQuestion[],
  answersByQuestionId: Record<string, string | string[] | undefined | null>
): AttemptGrade {
  const perQuestion = questions.map((q) =>
    autoGradeQuestion(q, answersByQuestionId[q.id])
  );
  const earned = Math.round(perQuestion.reduce((s, r) => s + r.earned, 0) * 100) / 100;
  const total = perQuestion.reduce((s, r) => s + r.max, 0);
  const percentage = total > 0 ? Math.round((earned / total) * 100) : 0;
  return { earned, total, percentage, grade: calculateGrade(percentage), perQuestion };
}

export function gradeFromPercentage(pct: number): string {
  return calculateGrade(pct);
}

// ─── Assignment submission state machine ─────────────────────

export type SubmissionStatus = "assigned" | "submitted" | "graded";

export const SUBMISSION_TRANSITIONS: Record<SubmissionStatus, SubmissionStatus[]> = {
  assigned: ["submitted"],
  submitted: ["graded", "assigned"],
  graded: ["assigned"],
};

/** assigned → submitted → graded only; teacher `reopen` moves back to assigned. */
export function canTransition(from: SubmissionStatus, to: SubmissionStatus): boolean {
  return (SUBMISSION_TRANSITIONS[from] || []).includes(to);
}

export interface SubmissionLike {
  dueDate?: string | null;
  submittedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

/** Late when the submission timestamp is past the assignment due date. */
export function isLateSubmission(assignment: SubmissionLike, submission: SubmissionLike, now: Date = new Date()): boolean {
  const due = assignment.dueDate ? new Date(assignment.dueDate).getTime() : NaN;
  if (isNaN(due)) return false;
  const at = submission.submittedAt ?? submission.createdAt ?? now;
  return new Date(at).getTime() > due;
}

export function submissionStatus(
  assignment: SubmissionLike,
  submission: { status?: SubmissionStatus; submittedAt?: Date | string | null; createdAt?: Date | string | null } | null,
  now: Date = new Date()
): { status: SubmissionStatus; late: boolean } {
  if (!submission) {
    const due = assignment.dueDate ? new Date(assignment.dueDate).getTime() : NaN;
    const overdue = !isNaN(due) && now.getTime() > due;
    return { status: "assigned", late: overdue };
  }
  const status: SubmissionStatus = submission.status ?? "submitted";
  return { status, late: isLateSubmission(assignment, submission, now) };
}

// ─── Timed exam attempt window ───────────────────────────────

export function attemptExpiresAt(startedAt: Date | string, durationMinutes: number): Date {
  return new Date(new Date(startedAt).getTime() + durationMinutes * 60_000);
}

export function isAttemptWithinWindow(
  startedAt: Date | string,
  durationMinutes: number,
  now: Date = new Date()
): boolean {
  return new Date(now).getTime() <= attemptExpiresAt(startedAt, durationMinutes).getTime();
}

export function remainingSeconds(
  startedAt: Date | string,
  durationMinutes: number,
  now: Date = new Date()
): number {
  return Math.max(
    0,
    Math.floor((attemptExpiresAt(startedAt, durationMinutes).getTime() - new Date(now).getTime()) / 1000)
  );
}
