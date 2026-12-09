// validators/quiz/index.ts
import { z } from "zod";

const QuizQuestionSchema = z.object({
  // Stable id — assigned by the service at create time when absent, so
  // grading resolves answers by id and never by positional index.
  id: z.string().optional(),
  question: z.string().min(1, "Question is required"),
  options: z.array(z.string()).min(2, "At least 2 options required"),
  correct: z.union([z.string(), z.array(z.string()).min(1)]),
  type: z.enum(["single", "multi"]).optional().default("single"),
  marks: z.number().min(0.5).max(100).optional().default(1),
});

export const CreateQuizSchema = z.object({
  title: z.string().min(1, "Title is required"),
  classGrade: z.string().min(1, "Class is required"),
  section: z.string().min(1, "Section is required"),
  subject: z.string().optional().default(""),
  dueDate: z.string().nullable().optional(),
  // 'quiz' = untimed practice (legacy); 'exam' = timed, one attempt, marks sink.
  mode: z.enum(["quiz", "exam"]).optional().default("quiz"),
  durationMinutes: z.number().int().min(1).max(180).optional(),
  term: z.string().optional(),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  questions: z.array(QuizQuestionSchema).min(1, "At least 1 question required"),
}).refine(
  (d) => d.mode !== "exam" || (d.durationMinutes !== undefined && d.durationMinutes >= 1),
  { message: "Exam mode requires durationMinutes (1–180)", path: ["durationMinutes"] }
);
export type CreateQuizInput = z.infer<typeof CreateQuizSchema>;

export const SubmitQuizSchema = z.object({
  quizId: z.string().min(1, "Quiz ID is required"),
  studentId: z.string().min(1, "Student ID is required"),
  studentName: z.string().optional(),
  // Answers keyed by stable questionId; legacy positional submits (no
  // questionId) still resolve by index for backward compatibility.
  answers: z.array(z.object({
    questionId: z.string().optional(),
    selected: z.union([z.string(), z.array(z.string())]),
  })).min(1, "At least 1 answer required"),
  // Exam mode: the attempt this submission belongs to.
  attemptId: z.string().optional(),
  startedAt: z.string().optional(),
});
export type SubmitQuizInput = z.infer<typeof SubmitQuizSchema>;

export const StartExamSchema = z.object({
  quizId: z.string().min(1, "Quiz ID is required"),
  studentId: z.string().min(1, "Student ID is required"),
  studentName: z.string().optional(),
});
export type StartExamInput = z.infer<typeof StartExamSchema>;
