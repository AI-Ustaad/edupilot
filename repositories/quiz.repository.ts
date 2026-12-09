// repositories/quiz.repository.ts
import { BaseRepository } from "./base.repository";
import { dbTimestamp } from "@/lib/firebase-admin";
import type { Quiz, QuizSubmission, QuizAttempt } from "@/types/quiz";
import type { IQuizRepository } from "@/interfaces/IQuizRepository";

export class QuizRepository extends BaseRepository<Quiz> implements IQuizRepository {
  constructor() {
    super("quizzes");
  }

  async findSubmissionsByStudent(studentId: string, tenantId: string): Promise<(QuizSubmission & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection("quiz_submissions")
        .where("studentId", "==", studentId)
        .where("tenantId", "==", tenantId)
        .get();
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as QuizSubmission & { id: string }));
      return list.sort((a: any, b: any) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
    } catch {
      return [];
    }
  }

  // ─── Timed exam attempts (collection `quiz_attempts`) ─────────
  // A started-but-unsubmitted attempt lives here, never in quiz_submissions,
  // so it can never look like a result.

  async createAttempt(data: Omit<QuizAttempt, "id" | "createdAt" | "updatedAt">, tenantId: string): Promise<string> {
    const docRef = await this.db.collection("quiz_attempts").add({
      ...data,
      tenantId,
      schoolId: tenantId,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
    });
    return docRef.id;
  }

  async findAttemptById(attemptId: string, tenantId: string): Promise<(QuizAttempt & { id: string }) | null> {
    try {
      const doc = await this.db.collection("quiz_attempts").doc(attemptId).get();
      if (!doc.exists) return null;
      const data = doc.data() as QuizAttempt;
      if (data.tenantId !== tenantId) return null;
      return { ...data, id: doc.id } as QuizAttempt & { id: string };
    } catch {
      return null;
    }
  }

  async findAttemptsByQuizStudent(quizId: string, studentId: string, tenantId: string): Promise<(QuizAttempt & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection("quiz_attempts")
        .where("quizId", "==", quizId)
        .where("studentId", "==", studentId)
        .where("tenantId", "==", tenantId)
        .get();
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as QuizAttempt & { id: string }));
      return list.sort((a: any, b: any) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
    } catch {
      return [];
    }
  }

  async updateAttempt(attemptId: string, data: Partial<QuizAttempt>, tenantId: string): Promise<void> {
    const existing = await this.findAttemptById(attemptId, tenantId);
    if (!existing) throw new Error(`Attempt ${attemptId} not found`);
    await this.db.collection("quiz_attempts").doc(attemptId).update({
      ...data,
      updatedAt: dbTimestamp,
    });
  }

  async findSubmissionsByQuiz(quizId: string, tenantId: string): Promise<(QuizSubmission & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection("quiz_submissions")
        .where("quizId", "==", quizId)
        .where("tenantId", "==", tenantId)
        .get();
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as QuizSubmission & { id: string }));
      return list.sort((a: any, b: any) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
    } catch {
      return [];
    }
  }

  async createSubmission(data: Omit<QuizSubmission, "id" | "createdAt">, tenantId: string): Promise<string> {
    const docRef = await this.db.collection("quiz_submissions").add({
      ...data,
      tenantId,
      schoolId: tenantId,
      createdAt: dbTimestamp,
    });
    return docRef.id;
  }
}
