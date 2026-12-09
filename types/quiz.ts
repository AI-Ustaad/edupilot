// types/quiz.ts
export type QuizMode = "quiz" | "exam";

export interface Quiz {
  id: string;
  tenantId: string;
  title: string;
  classGrade: string;
  section: string;
  subject: string;
  dueDate?: string | null;
  /** 'quiz' = untimed practice (legacy behaviour); 'exam' = timed, one attempt. */
  mode?: QuizMode;
  /** Exam only: allowed minutes per attempt (1–180). */
  durationMinutes?: number;
  /** Exam only: term the auto-graded result is written into marks under. */
  term?: string;
  /** Sum of per-question marks; computed at create time (default 1/question). */
  totalMarks?: number;
  /** Exam only: optional attempt window. */
  startsAt?: string | null;
  endsAt?: string | null;
  questions: QuizQuestion[];
  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

export interface QuizQuestion {
  /** Stable id — grading resolves answers by id, never by positional index. */
  id?: string;
  question: string;
  options: string[];
  /** Single: the one correct option. Multi: every correct option. */
  correct: string | string[];
  /** 'single' (default) or 'multi' (partial credit). */
  type?: "single" | "multi";
  /** Marks this question is worth (default 1). */
  marks?: number;
}

export type QuizAttemptStatus = "started" | "submitted" | "expired";

export interface QuizAttempt {
  id: string;
  tenantId: string;
  quizId: string;
  studentId: string;
  studentName: string;
  startedAt: Date | string;
  /** startedAt + durationMinutes, enforced server-side. */
  expiresAt: Date | string;
  durationMinutes: number;
  status: QuizAttemptStatus;
  submittedAt?: Date | string | null;
  submissionId?: string;
  submittedBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

export interface QuizSubmission {
  id: string;
  tenantId: string;
  quizId: string;
  studentId: string;
  studentName: string;
  answers: GradedAnswer[];
  correct: number;
  total: number;
  percentage: number;
  /** Marks-based score (exam mode): earned out of totalMarks. */
  earned?: number;
  totalMarks?: number;
  grade?: string;
  attemptId?: string;
  startedAt?: Date | string | null;
  submittedAt?: Date | string | null;
  /** 'submitted' normally; 'late' when submitted after the attempt window. */
  status?: string;
  submittedBy: string;
  createdAt: Date;
}

export interface GradedAnswer {
  questionId?: string;
  selected: string | string[];
  correct: boolean | "partial";
  /** Marks earned on this question (exam mode). */
  earned?: number;
  /** Marks this question was worth (exam mode). */
  max?: number;
}
