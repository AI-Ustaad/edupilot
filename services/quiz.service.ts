// services/quiz.service.ts
import { randomUUID } from "crypto";
import { QuizRepository } from "@/repositories/quiz.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { CreateQuizSchema, SubmitQuizSchema, StartExamSchema } from "@/validators/quiz";
import { MarksService } from "@/services/marks.service";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import { gradeAttempt, isAttemptWithinWindow, attemptExpiresAt } from "@/lib/utils/lms-grading";
import { BusinessError, NotFoundException } from "@/errors/AppError";
import type { IQuizRepository } from "@/interfaces/IQuizRepository";
import type { Quiz, QuizAttempt } from "@/types/quiz";
import type { IQuizService } from "@/interfaces/IQuizService";

export class QuizService implements IQuizService {
  private audit: AuditService;
  private validation: ValidationService;
  private studentRepo: StudentRepository;
  private marksService: MarksService | null;

  constructor(
    private repo: IQuizRepository = new QuizRepository(),
    marksService?: MarksService | null,
    studentRepo?: StudentRepository
  ) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.marksService = marksService ?? null;
    this.studentRepo = studentRepo ?? new StudentRepository();
  }

  private getMarksService(): MarksService {
    if (!this.marksService) this.marksService = new MarksService();
    return this.marksService;
  }

  async createQuiz(data: unknown, tenantId: string, userId: string): Promise<Quiz> {
    const parsed = this.validation.validateOrThrow(CreateQuizSchema, data);

    // Stable question ids (grading resolves answers by id, never by index)
    // + normalise multi-answer `correct` to an array + compute totalMarks.
    const questions = parsed.questions.map((q) => {
      const type = q.type ?? (Array.isArray(q.correct) ? "multi" : "single");
      const correct = type === "multi"
        ? (Array.isArray(q.correct) ? q.correct : [q.correct])
        : (Array.isArray(q.correct) ? q.correct[0] : q.correct);
      return {
        ...q,
        id: q.id || randomUUID(),
        type,
        correct,
        marks: q.marks ?? 1,
      };
    });
    const totalMarks = questions.reduce((s, q) => s + (q.marks ?? 1), 0);

    const createData: Omit<Quiz, "id" | "createdAt" | "updatedAt"> = {
      ...parsed,
      questions,
      totalMarks,
      tenantId,
      createdBy: userId,
    } as Omit<Quiz, "id" | "createdAt" | "updatedAt">;

    const id = await this.repo.create(createData, tenantId);
    const quiz = await this.repo.findById(id, tenantId);
    if (!quiz) throw new Error("Quiz created but could not be retrieved");

    await this.audit.log({
      action: "quiz.created",
      userId,
      tenantId,
      entityId: id,
      entityType: "quiz",
      metadata: { title: parsed.title, classGrade: parsed.classGrade, subject: parsed.subject, mode: parsed.mode },
    });

    await eventBus.publish(EVENTS.QUIZ_CREATED, {
      tenantId,
      quizId: id,
      title: parsed.title,
      classGrade: parsed.classGrade,
      createdBy: userId,
    }, tenantId);

    return quiz as Quiz;
  }

  async listQuizzes(tenantId: string): Promise<(Quiz & { id: string })[]> {
    const list = await this.repo.findAll(tenantId);
    const cleanList: (Quiz & { id: string })[] = [];
    for (const q of list) {
      // Clean only specific stuck test residue from the 23 Nov audit
      if (String(q.title || "").trim() === "TEST — Audit Quiz") {
        this.repo.delete(q.id, tenantId).catch(() => {});
      } else {
        cleanList.push(q);
      }
    }
    return cleanList;
  }

  async getQuizById(id: string, tenantId: string): Promise<(Quiz & { id: string }) | null> {
    return this.repo.findById(id, tenantId);
  }

  /**
   * Start a timed exam attempt. One attempt per student per exam: a
   * submitted attempt blocks a new start, an in-progress attempt inside its
   * window is returned for resume, and an expired attempt is marked expired
   * and blocks a new start (the attempt is consumed).
   */
  async startExam(data: unknown, tenantId: string, userId: string): Promise<QuizAttempt & { id: string }> {
    const parsed = this.validation.validateOrThrow(StartExamSchema, data);

    const quiz = await this.repo.findById(parsed.quizId, tenantId);
    if (!quiz) throw new NotFoundException("Quiz not found");
    if ((quiz.mode ?? "quiz") !== "exam") {
      throw new BusinessError("Only exam-mode quizzes support timed attempts");
    }
    const durationMinutes = quiz.durationMinutes ?? 0;
    if (!durationMinutes || durationMinutes < 1) {
      throw new BusinessError("Exam has no duration configured");
    }

    const now = new Date();
    if (quiz.startsAt && now < new Date(quiz.startsAt)) {
      throw new BusinessError("This exam has not started yet");
    }
    if (quiz.endsAt && now > new Date(quiz.endsAt)) {
      throw new BusinessError("This exam has ended");
    }

    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) throw new NotFoundException(`Student ${parsed.studentId} not found`);

    const attempts = await this.repo.findAttemptsByQuizStudent(parsed.quizId, parsed.studentId, tenantId);
    for (const a of attempts) {
      if (a.status === "submitted") {
        throw new BusinessError("This exam has already been submitted for this student");
      }
      if (a.status === "started") {
        if (isAttemptWithinWindow(a.startedAt, a.durationMinutes, now)) {
          return a; // resume the live attempt
        }
        await this.repo.updateAttempt(a.id, { status: "expired" }, tenantId);
        throw new BusinessError("The previous attempt expired; the exam can no longer be started");
      }
    }

    const startedAt = now;
    const attemptId = await this.repo.createAttempt({
      quizId: parsed.quizId,
      studentId: parsed.studentId,
      studentName: parsed.studentName || (student as any).fullName || "Unknown",
      startedAt,
      expiresAt: attemptExpiresAt(startedAt, durationMinutes),
      durationMinutes,
      status: "started",
      submittedBy: userId,
      tenantId,
    }, tenantId);

    const attempt = await this.repo.findAttemptById(attemptId, tenantId);
    if (!attempt) throw new Error("Exam attempt created but could not be retrieved");

    await this.audit.log({
      action: "exam.started",
      userId,
      tenantId,
      entityId: attemptId,
      entityType: "quiz_attempt",
      metadata: { quizId: parsed.quizId, studentId: parsed.studentId, durationMinutes },
    });

    await eventBus.publish(EVENTS.EXAM_STARTED, {
      tenantId,
      quizId: parsed.quizId,
      studentId: parsed.studentId,
      attemptId,
    }, tenantId);

    return attempt;
  }

  async submitQuiz(data: unknown, tenantId: string, userId: string): Promise<{
    id: string;
    correct: number;
    total: number;
    percentage: number;
    earned: number;
    totalMarks: number;
    grade: string;
    perQuestion: { questionId: string; selected: string | string[]; earned: number; max: number; correct: boolean | "partial" }[];
  }> {
    const parsed = this.validation.validateOrThrow(SubmitQuizSchema, data);

    // Load quiz
    const quiz = await this.repo.findById(parsed.quizId, tenantId);
    if (!quiz) throw new NotFoundException("Quiz not found");

    const questions = (quiz.questions || []).map((q, idx) => ({
      id: q.id || `q${idx}`,
      type: q.type ?? (Array.isArray(q.correct) ? "multi" : "single") as "single" | "multi",
      marks: q.marks ?? 1,
      correct: q.correct,
      options: q.options,
    }));

    // Resolve answers by stable questionId; legacy positional submits
    // (no questionId) fall back to index order.
    const answersByQuestionId: Record<string, string | string[]> = {};
    parsed.answers.forEach((ans, idx) => {
      const qid = ans.questionId || questions[idx]?.id;
      if (qid) answersByQuestionId[qid] = ans.selected;
    });

    const grade = gradeAttempt(questions, answersByQuestionId);
    const correct = grade.perQuestion.filter((r) => r.correct === true).length;
    const total = questions.length;
    const isExam = (quiz.mode ?? "quiz") === "exam";

    // Exam mode: the attempt window is enforced server-side, never by the client.
    let attempt: (QuizAttempt & { id: string }) | null = null;
    if (isExam) {
      if (!parsed.attemptId) {
        throw new BusinessError("Exam submissions require an attemptId — start the exam first");
      }
      attempt = await this.repo.findAttemptById(parsed.attemptId, tenantId);
      if (!attempt) throw new NotFoundException("Exam attempt not found");
      if (attempt.quizId !== parsed.quizId || attempt.studentId !== parsed.studentId) {
        throw new BusinessError("Exam attempt does not belong to this quiz/student");
      }
      if (attempt.status !== "started") {
        throw new BusinessError(`Exam attempt already ${attempt.status}`);
      }
      if (!isAttemptWithinWindow(attempt.startedAt, attempt.durationMinutes)) {
        await this.repo.updateAttempt(attempt.id, { status: "expired" }, tenantId);
        throw new BusinessError("The exam attempt has expired");
      }
    }

    const now = new Date();
    const submissionId = await this.repo.createSubmission({
      quizId: parsed.quizId,
      studentId: parsed.studentId,
      studentName: parsed.studentName || "Unknown",
      answers: grade.perQuestion.map((r) => ({
        questionId: r.questionId,
        selected: r.selected,
        correct: r.correct,
        earned: r.earned,
        max: r.max,
      })),
      correct,
      total,
      percentage: grade.percentage,
      earned: grade.earned,
      totalMarks: grade.total,
      grade: grade.grade,
      attemptId: parsed.attemptId ?? null,
      startedAt: attempt?.startedAt ?? parsed.startedAt ?? null,
      submittedAt: now,
      status: "submitted",
      submittedBy: userId,
      tenantId,
    }, tenantId);

    if (attempt) {
      await this.repo.updateAttempt(attempt.id, { status: "submitted", submittedAt: now, submissionId }, tenantId);
    }

    await this.audit.log({
      action: "quiz.submitted",
      userId,
      tenantId,
      entityId: submissionId,
      entityType: "quiz_submission",
      metadata: { quizId: parsed.quizId, studentId: parsed.studentId, percentage: grade.percentage, mode: quiz.mode ?? "quiz" },
    });

    await eventBus.publish(EVENTS.QUIZ_SUBMITTED, {
      tenantId,
      quizId: parsed.quizId,
      studentId: parsed.studentId,
      submissionId,
      percentage: grade.percentage,
    }, tenantId);

    if (isExam) {
      await eventBus.publish(EVENTS.EXAM_SUBMITTED, {
        tenantId,
        quizId: parsed.quizId,
        studentId: parsed.studentId,
        submissionId,
        attemptId: attempt?.id,
        earned: grade.earned,
        totalMarks: grade.total,
        percentage: grade.percentage,
      }, tenantId);

      // Exam result flows into marks under the exam term (default Final Exams).
      try {
        await this.writeExamMark(quiz, parsed.studentId, grade, tenantId, userId);
      } catch (err) {
        logger.error("[QuizService] exam mark write failed", { metadata: { error: err, quizId: parsed.quizId, studentId: parsed.studentId } });
      }
    }

    return { id: submissionId, correct, total, percentage: grade.percentage, earned: grade.earned, totalMarks: grade.total, grade: grade.grade, perQuestion: grade.perQuestion };
  }

  private async writeExamMark(
    quiz: Quiz & { id: string },
    studentId: string,
    grade: { earned: number; total: number; percentage: number; grade: string },
    tenantId: string,
    userId: string
  ): Promise<void> {
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student || !student.classGrade) return;
    await this.getMarksService().saveMark({
      studentId,
      studentName: (student as any).fullName || "",
      classGrade: student.classGrade,
      section: student.section || "A",
      term: quiz.term || "Final Exams",
      subject: quiz.subject || "General",
      marksObtained: grade.earned,
      totalMarks: grade.total,
      percentage: grade.percentage,
      grade: grade.grade,
    }, tenantId, userId);
  }

  async deleteQuiz(id: string, tenantId: string): Promise<void> {
    await this.repo.delete(id, tenantId);
    await this.audit.log({
      action: "quiz.deleted",
      userId: "system",
      tenantId,
      entityId: id,
      entityType: "quiz",
    });

    await eventBus.publish(EVENTS.QUIZ_DELETED, {
      tenantId,
      quizId: id,
    }, tenantId);
  }

  async getSubmissions(quizId: string, tenantId: string) {
    return this.repo.findSubmissionsByQuiz(quizId, tenantId);
  }

  async getSubmissionsForStudent(studentId: string, tenantId: string) {
    return this.repo.findSubmissionsByStudent(studentId, tenantId);
  }

  async getAttemptsForStudent(quizId: string, studentId: string, tenantId: string) {
    return this.repo.findAttemptsByQuizStudent(quizId, studentId, tenantId);
  }
}
