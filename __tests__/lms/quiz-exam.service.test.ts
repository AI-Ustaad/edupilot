// __tests__/lms/quiz-exam.service.test.ts
// Timed exam mode: attempts, server-side window, duplicate guard, instant
// auto-grade + marks write (Top 10 #6), with mocked repos.
import { QuizService } from "@/services/quiz.service";
import { EVENTS } from "@/lib/events/event-types";

const mockStudentRepo = {
  findById: jest.fn(),
};
const mockAuditLog = jest.fn();

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const mockPublish = (require("@/lib/events") as any).eventBus.publish as jest.Mock;

const EXAM_QUIZ = {
  id: "quiz-1",
  title: "Midterm — General Science",
  classGrade: "Class 1",
  section: "A",
  subject: "Mathematics",
  mode: "exam",
  durationMinutes: 10,
  term: "1st Term",
  totalMarks: 7,
  questions: [
    { id: "q1", question: "Capital of France?", options: ["Paris", "London"], correct: "Paris", type: "single", marks: 2 },
    { id: "q2", question: "Pick the even numbers", options: ["A", "B", "C", "D"], correct: ["A", "B"], type: "multi", marks: 4 },
    { id: "q3", question: "2 + 2?", options: ["3", "4"], correct: "4", type: "single", marks: 1 },
  ],
};

const QUIZ_MODE_QUIZ = { ...EXAM_QUIZ, id: "quiz-2", mode: "quiz", durationMinutes: undefined, term: undefined };

describe("QuizService exam mode (LMS #6)", () => {
  const tenantId = "test-tenant";
  const userId = "teacher-1";
  const studentId = "student-1";

  let repo: any;
  let marksService: any;
  let service: QuizService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStudentRepo.findById.mockResolvedValue({
      id: studentId, fullName: "Ahmed Shah", classGrade: "Class 1", section: "A",
    });
    mockAuditLog.mockResolvedValue(undefined);
    mockPublish.mockResolvedValue(undefined);

    repo = {
      findById: jest.fn(),
      findAll: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue("quiz-new"),
      delete: jest.fn(),
      createSubmission: jest.fn().mockResolvedValue("sub-1"),
      findSubmissionsByQuiz: jest.fn().mockResolvedValue([]),
      findSubmissionsByStudent: jest.fn().mockResolvedValue([]),
      createAttempt: jest.fn().mockResolvedValue("attempt-1"),
      findAttemptById: jest.fn().mockResolvedValue({
        id: "attempt-1", quizId: "quiz-1", studentId, status: "started",
        startedAt: new Date(), durationMinutes: 10,
      }),
      findAttemptsByQuizStudent: jest.fn().mockResolvedValue([]),
      updateAttempt: jest.fn().mockResolvedValue(undefined),
    };
    marksService = { saveMark: jest.fn().mockResolvedValue({ id: "m1", message: "ok" }) };
    service = new QuizService(repo, marksService, mockStudentRepo as any);
  });

  describe("createQuiz", () => {
    test("assigns stable question ids and computes totalMarks", async () => {
      repo.findById.mockResolvedValue({ ...EXAM_QUIZ, id: "quiz-new" });
      const created = await service.createQuiz({
        title: EXAM_QUIZ.title,
        classGrade: "Class 1",
        section: "A",
        subject: "Mathematics",
        mode: "exam",
        durationMinutes: 10,
        term: "1st Term",
        questions: [
          { question: "Capital of France?", options: ["Paris", "London"], correct: "Paris", marks: 2 },
          { question: "Pick the even numbers", options: ["A", "B", "C", "D"], correct: ["A", "B"], type: "multi", marks: 4 },
          { question: "2 + 2?", options: ["3", "4"], correct: "4", marks: 1 },
        ],
      }, tenantId, userId);

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
        mode: "exam",
        durationMinutes: 10,
        term: "1st Term",
        totalMarks: 7,
      }), tenantId);
      const storedQuestions = repo.create.mock.calls[0][0].questions;
      expect(storedQuestions).toHaveLength(3);
      expect(storedQuestions.every((q: any) => typeof q.id === "string" && q.id.length > 0)).toBe(true);
      expect(new Set(storedQuestions.map((q: any) => q.id)).size).toBe(3);
      expect(created).toBeTruthy();
    });

    test("exam mode without duration is rejected by the validator", async () => {
      await expect(service.createQuiz({
        title: "No duration exam",
        classGrade: "Class 1",
        section: "A",
        subject: "Mathematics",
        mode: "exam",
        questions: [{ question: "Q?", options: ["a", "b"], correct: "a" }],
      }, tenantId, userId)).rejects.toThrow();
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe("startExam", () => {
    test("creates an attempt with startedAt + expiresAt = start + duration", async () => {
      repo.findById.mockResolvedValue(EXAM_QUIZ);
      const before = Date.now();
      const attempt = await service.startExam(
        { quizId: "quiz-1", studentId, studentName: "Ahmed Shah" },
        tenantId,
        userId
      );
      const after = Date.now();
      expect(repo.createAttempt).toHaveBeenCalledTimes(1);
      const payload = repo.createAttempt.mock.calls[0][0];
      expect(payload.status).toBe("started");
      expect(payload.durationMinutes).toBe(10);
      expect(new Date(payload.startedAt).getTime()).toBeGreaterThanOrEqual(before);
      expect(new Date(payload.expiresAt).getTime() - new Date(payload.startedAt).getTime()).toBe(10 * 60_000);
      expect(new Date(payload.startedAt).getTime()).toBeLessThanOrEqual(after);
      expect(attempt).toBeTruthy();
      expect(mockPublish).toHaveBeenCalledWith(EVENTS.EXAM_STARTED, expect.objectContaining({ quizId: "quiz-1", studentId }), tenantId);
    });

    test("a live in-progress attempt is returned for resume (no second attempt)", async () => {
      repo.findById.mockResolvedValue(EXAM_QUIZ);
      const live = {
        id: "attempt-1", quizId: "quiz-1", studentId, status: "started",
        startedAt: new Date(), durationMinutes: 10,
      };
      repo.findAttemptsByQuizStudent.mockResolvedValue([live]);
      const attempt = await service.startExam({ quizId: "quiz-1", studentId }, tenantId, userId);
      expect(attempt).toEqual(live);
      expect(repo.createAttempt).not.toHaveBeenCalled();
    });

    test("a submitted attempt blocks a new start (duplicate guard)", async () => {
      repo.findById.mockResolvedValue(EXAM_QUIZ);
      repo.findAttemptsByQuizStudent.mockResolvedValue([
        { id: "attempt-1", quizId: "quiz-1", studentId, status: "submitted", startedAt: new Date(), durationMinutes: 10 },
      ]);
      await expect(
        service.startExam({ quizId: "quiz-1", studentId }, tenantId, userId)
      ).rejects.toThrow("already been submitted");
      expect(repo.createAttempt).not.toHaveBeenCalled();
    });

    test("a non-exam quiz rejects startExam", async () => {
      repo.findById.mockResolvedValue(QUIZ_MODE_QUIZ);
      await expect(
        service.startExam({ quizId: "quiz-2", studentId }, tenantId, userId)
      ).rejects.toThrow("Only exam-mode quizzes");
    });
  });

  describe("submitQuiz — exam mode", () => {
    const liveAttempt = {
      id: "attempt-1", quizId: "quiz-1", studentId, status: "started",
      startedAt: new Date(), durationMinutes: 10,
    };

    beforeEach(() => {
      repo.findById.mockResolvedValue(EXAM_QUIZ);
      repo.findAttemptById.mockResolvedValue({ ...liveAttempt });
    });

    test("in-window submit auto-grades instantly and writes the mark under the exam term", async () => {
      const result = await service.submitQuiz({
        quizId: "quiz-1",
        studentId,
        studentName: "Ahmed Shah",
        attemptId: "attempt-1",
        answers: [
          { questionId: "q1", selected: "Paris" },
          { questionId: "q2", selected: ["A", "B"] },
          { questionId: "q3", selected: "4" },
        ],
      }, tenantId, userId);

      expect(result).toMatchObject({ correct: 3, total: 3, percentage: 100, earned: 7, totalMarks: 7, grade: "A+" });
      expect(result.perQuestion).toHaveLength(3);
      expect(repo.updateAttempt).toHaveBeenCalledWith("attempt-1", expect.objectContaining({
        status: "submitted",
        submissionId: "sub-1",
      }), tenantId);
      expect(marksService.saveMark).toHaveBeenCalledWith(expect.objectContaining({
        studentId,
        term: "1st Term",
        subject: "Mathematics",
        marksObtained: 7,
        totalMarks: 7,
        percentage: 100,
        grade: "A+",
      }), tenantId, userId);
      expect(mockPublish).toHaveBeenCalledWith(EVENTS.EXAM_SUBMITTED, expect.objectContaining({ attemptId: "attempt-1" }), tenantId);
    });

    test("partial multi-answer credit flows through to the mark", async () => {
      const result = await service.submitQuiz({
        quizId: "quiz-1",
        studentId,
        attemptId: "attempt-1",
        answers: [
          { questionId: "q1", selected: "Paris" },   // 2
          { questionId: "q2", selected: ["A"] },     // 2 of 4
          { questionId: "q3", selected: "3" },       // 0
        ],
      }, tenantId, userId);
      expect(result).toMatchObject({ earned: 4, totalMarks: 7, percentage: 57, grade: "D" });
      expect(marksService.saveMark).toHaveBeenCalledWith(expect.objectContaining({
        marksObtained: 4, totalMarks: 7, percentage: 57,
      }), tenantId, userId);
    });

    test("submit after expiry is rejected and the attempt is marked expired", async () => {
      const expired = {
        ...liveAttempt,
        startedAt: new Date(Date.now() - 20 * 60_000), // started 20 min ago, 10-min exam
      };
      repo.findAttemptById.mockResolvedValue(expired);
      await expect(service.submitQuiz({
        quizId: "quiz-1",
        studentId,
        attemptId: "attempt-1",
        answers: [{ questionId: "q1", selected: "Paris" }],
      }, tenantId, userId)).rejects.toThrow("expired");
      expect(repo.updateAttempt).toHaveBeenCalledWith("attempt-1", { status: "expired" }, tenantId);
      expect(repo.createSubmission).not.toHaveBeenCalled();
      expect(marksService.saveMark).not.toHaveBeenCalled();
    });

    test("exam submit without attemptId is rejected", async () => {
      await expect(service.submitQuiz({
        quizId: "quiz-1",
        studentId,
        answers: [{ questionId: "q1", selected: "Paris" }],
      }, tenantId, userId)).rejects.toThrow("attemptId");
      expect(repo.createSubmission).not.toHaveBeenCalled();
    });

    test("a second submit on an already-submitted attempt is rejected (duplicate guard)", async () => {
      repo.findAttemptById.mockResolvedValue({ ...liveAttempt, status: "submitted" });
      await expect(service.submitQuiz({
        quizId: "quiz-1",
        studentId,
        attemptId: "attempt-1",
        answers: [{ questionId: "q1", selected: "Paris" }],
      }, tenantId, userId)).rejects.toThrow("already submitted");
      expect(repo.createSubmission).not.toHaveBeenCalled();
    });
  });

  describe("submitQuiz — legacy quiz mode + positional answers", () => {
    test("positional answers still grade correctly (backward compatible)", async () => {
      repo.findById.mockResolvedValue(QUIZ_MODE_QUIZ);
      const result = await service.submitQuiz({
        quizId: "quiz-2",
        studentId,
        answers: [{ selected: "Paris" }, { selected: ["A", "B"] }, { selected: "4" }],
      }, tenantId, userId);
      expect(result).toMatchObject({ correct: 3, percentage: 100, earned: 7 });
      // Plain quizzes do not write marks and need no attempt.
      expect(marksService.saveMark).not.toHaveBeenCalled();
      expect(repo.updateAttempt).not.toHaveBeenCalled();
    });
  });
});
