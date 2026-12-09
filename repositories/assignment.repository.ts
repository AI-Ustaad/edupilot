// repositories/assignment.repository.ts
import { BaseRepository } from "./base.repository";
import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import type { Assignment, AssignmentSubmission } from "@/types/teacher";
import type { IAssignmentRepository } from "@/interfaces/IAssignmentRepository";

export class AssignmentRepository extends BaseRepository<Assignment> implements IAssignmentRepository {
  constructor() {
    super("assignments");
  }

  async findSubmissionsByAssignment(assignmentId: string, tenantId: string): Promise<(AssignmentSubmission & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection("submissions")
        .where("assignmentId", "==", assignmentId)
        .where("tenantId", "==", tenantId)
        .get();
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AssignmentSubmission & { id: string }));
      return list.sort((a: any, b: any) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
    } catch {
      return [];
    }
  }

  async findSubmissionById(submissionId: string, tenantId: string): Promise<(AssignmentSubmission & { id: string }) | null> {
    try {
      const doc = await this.db.collection("submissions").doc(submissionId).get();
      if (!doc.exists) return null;
      const data = doc.data() as AssignmentSubmission;
      if (data.tenantId !== tenantId) return null;
      return { ...data, id: doc.id } as AssignmentSubmission & { id: string };
    } catch {
      return null;
    }
  }

  async findSubmissionsByStudent(studentId: string, tenantId: string): Promise<(AssignmentSubmission & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection("submissions")
        .where("studentId", "==", studentId)
        .where("tenantId", "==", tenantId)
        .get();
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AssignmentSubmission & { id: string }));
      return list.sort((a: any, b: any) => {
        const tA = new Date(a.createdAt || 0).getTime();
        const tB = new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
    } catch {
      return [];
    }
  }

  async updateSubmission(submissionId: string, data: Partial<AssignmentSubmission>, tenantId: string): Promise<void> {
    const existing = await this.findSubmissionById(submissionId, tenantId);
    if (!existing) throw new Error(`Submission ${submissionId} not found`);
    // Firestore rejects undefined values — strip them (cleared fields are
    // passed as null/"" by callers, or omitted here).
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) clean[k] = v;
    }
    await this.db.collection("submissions").doc(submissionId).update({
      ...clean,
      updatedAt: dbTimestamp,
    });
  }

  async createSubmission(data: Omit<AssignmentSubmission, "id" | "createdAt">, tenantId: string): Promise<string> {
    const docRef = await this.db.collection("submissions").add({
      ...data,
      tenantId: tenantId || (data as any).tenantId,
      schoolId: tenantId || (data as any).schoolId,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
    });
    return docRef.id;
  }
}
