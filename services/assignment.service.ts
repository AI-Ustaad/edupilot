import { AssignmentRepository } from "@/repositories/assignment.repository";
import { StorageRepository } from "@/repositories/storage.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { CreateAssignmentSchema, UpdateAssignmentSchema, GradeSubmissionSchema, SubmitAssignmentContentSchema } from "@/validators/teacher";
import { MarksService } from "@/services/marks.service";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import { calculateGrade } from "@/lib/utils/grading";
import { canonicalizeSubject, formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { isLateSubmission } from "@/lib/utils/lms-grading";
import { BusinessError, NotFoundException } from "@/errors/AppError";
import type { IAssignmentRepository } from "@/interfaces/IAssignmentRepository";
import type { Assignment, AssignmentSubmission } from "@/types/teacher";
import type { IAssignmentService } from "@/interfaces/IAssignmentService";

/** Term under which assignment averages are rolled up into the marks ledger. */
export const ASSIGNMENT_MARKS_TERM = "Assignments";

export class AssignmentService implements IAssignmentService {
  private audit: AuditService;
  private validation: ValidationService;
  private storageRepo: StorageRepository;
  private studentRepo: StudentRepository;
  private marksService: MarksService | null;

  constructor(
    private repo: IAssignmentRepository = new AssignmentRepository(),
    marksService?: MarksService | null
  ) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.storageRepo = new StorageRepository();
    this.studentRepo = new StudentRepository();
    this.marksService = marksService ?? null;
  }

  private getMarksService(): MarksService {
    if (!this.marksService) this.marksService = new MarksService();
    return this.marksService;
  }

  async createAssignment(data: unknown, tenantId: string, userId: string): Promise<Assignment> {
    const parsed = this.validation.validateOrThrow(CreateAssignmentSchema, data);

    const createData: Omit<Assignment, "id" | "createdAt" | "updatedAt"> = {
      ...parsed,
      tenantId,
      createdBy: userId,
    } as Omit<Assignment, "id" | "createdAt" | "updatedAt">;

    const id = await this.repo.create(createData, tenantId);
    const assignment = await this.repo.findById(id, tenantId);
    if (!assignment) throw new Error("Assignment created but could not be retrieved");

    await invalidateCache(`dashboard:${tenantId}`);
    await this.audit.log({
      action: "assignment.created",
      userId,
      tenantId,
      entityId: id,
      entityType: "assignment",
      metadata: { title: parsed.title, classGrade: parsed.classGrade, subject: parsed.subject },
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_CREATED, {
      tenantId,
      assignmentId: id,
      title: parsed.title,
      classGrade: parsed.classGrade,
      subject: parsed.subject,
      createdBy: userId,
    }, tenantId);

    return assignment as Assignment;
  }

  async listAssignments(tenantId: string, page = 1, limit = 50): Promise<{ data: (Assignment & { id: string })[]; total: number; page: number; totalPages: number }> {
    const result = await this.repo.paginate(tenantId, page, limit, "createdAt", "desc");
    const cleanData: (Assignment & { id: string })[] = [];
    for (const a of result.data) {
      // Clean only specific stuck test residue from the 23 Nov audit
      if (String(a.title || "").trim() === "TEST — Audit Assignment") {
        this.repo.delete(a.id, tenantId).catch(() => {});
      } else {
        cleanData.push(a);
      }
    }
    return { ...result, data: cleanData, total: cleanData.length };
  }

  async getAssignmentById(id: string, tenantId: string): Promise<(Assignment & { id: string }) | null> {
    return this.repo.findById(id, tenantId);
  }

  async updateAssignment(id: string, data: unknown, tenantId: string, userId: string): Promise<void> {
    const parsed = this.validation.validateOrThrow(UpdateAssignmentSchema, data);
    await this.repo.update(id, parsed, tenantId);
    await invalidateCache(`dashboard:${tenantId}`);

    await this.audit.log({
      action: "assignment.updated",
      userId,
      tenantId,
      entityId: id,
      entityType: "assignment",
      metadata: { updates: parsed },
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_UPDATED, {
      tenantId,
      assignmentId: id,
      updates: parsed,
      updatedBy: userId,
    }, tenantId);
  }

  async deleteAssignment(id: string, tenantId: string, userId: string): Promise<void> {
    await this.repo.delete(id, tenantId);
    await invalidateCache(`dashboard:${tenantId}`);
    await this.audit.log({
      action: "assignment.deleted",
      userId,
      tenantId,
      entityId: id,
      entityType: "assignment",
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_DELETED, {
      tenantId,
      assignmentId: id,
      deletedBy: userId,
    }, tenantId);
  }

  /**
   * Submit assignment content (text and/or file) for a student.
   * State machine: a submission in `submitted` or `graded` blocks a second
   * submit; only a teacher `reopen` (status back to `assigned`) allows a
   * fresh submit, which updates the reopened row in place.
   */
  async submitAssignmentContent(
    data: unknown,
    tenantId: string,
    userId: string
  ): Promise<{ id: string; status: string; late: boolean }> {
    const parsed = this.validation.validateOrThrow(SubmitAssignmentContentSchema, data);

    const assignment = await this.repo.findById(parsed.assignmentId, tenantId);
    if (!assignment) {
      throw new NotFoundException(`Assignment ${parsed.assignmentId} not found`);
    }

    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) {
      throw new NotFoundException(`Student ${parsed.studentId} not found`);
    }

    const now = new Date();
    const late = isLateSubmission(assignment, { submittedAt: now });
    const existing = (await this.repo.findSubmissionsByStudent(parsed.studentId, tenantId))
      .find((s) => s.assignmentId === parsed.assignmentId);

    // Legacy rows have no status — they were submitted, so they block too.
    if (existing && (existing.status ?? "submitted") !== "assigned") {
      throw new BusinessError("This assignment has already been submitted for this student");
    }

    const payload = {
      assignmentId: parsed.assignmentId,
      studentId: parsed.studentId,
      studentName: parsed.studentName || (student as any).fullName || "Unknown",
      fileUrl: parsed.fileUrl || existing?.fileUrl || "",
      fileName: parsed.fileName || existing?.fileName || "",
      textContent: parsed.textContent ?? existing?.textContent ?? "",
      status: "submitted" as const,
      submittedAt: now,
      late,
      submittedBy: userId,
      tenantId,
    };

    let id: string;
    if (existing) {
      await this.repo.updateSubmission(existing.id, payload, tenantId);
      id = existing.id;
    } else {
      id = await this.repo.createSubmission(payload, tenantId);
    }

    await this.audit.log({
      action: "assignment.submitted",
      userId,
      tenantId,
      entityId: id,
      entityType: "assignment_submission",
      metadata: { assignmentId: parsed.assignmentId, studentId: parsed.studentId, late },
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_SUBMITTED, {
      tenantId,
      assignmentId: parsed.assignmentId,
      studentId: parsed.studentId,
      submissionId: id,
    }, tenantId);

    return { id, status: "submitted", late };
  }

  async submitAssignment(
    assignmentId: string,
    studentId: string,
    studentName: string,
    fileUrl: string,
    fileName: string,
    tenantId: string,
    userId: string
  ): Promise<string> {
    const result = await this.submitAssignmentContent(
      { assignmentId, studentId, studentName, fileUrl, fileName },
      tenantId,
      userId
    );
    return result.id;
  }

  /**
   * Grade (or re-grade) a submission. Marks must be within 0..totalMarks.
   * After grading, the student's per-subject assignment average is recomputed
   * and upserted as ONE marks row (term "Assignments") — one mark per
   * student+term+subject, so per-assignment grades never overwrite each other.
   */
  async gradeSubmission(
    data: unknown,
    tenantId: string,
    userId: string
  ): Promise<{ id: string; marksObtained: number; totalMarks: number; percentage: number }> {
    const parsed = this.validation.validateOrThrow(GradeSubmissionSchema, data);

    const submission = await this.repo.findSubmissionById(parsed.submissionId, tenantId);
    if (!submission) throw new NotFoundException(`Submission ${parsed.submissionId} not found`);
    if ((submission.status ?? "submitted") === "assigned") {
      throw new BusinessError("Cannot grade an assignment that has not been submitted");
    }

    const assignment = await this.repo.findById(submission.assignmentId, tenantId);
    if (!assignment) throw new NotFoundException(`Assignment ${submission.assignmentId} not found`);
    const totalMarks = assignment.totalMarks ?? 100;
    if (parsed.marksObtained > totalMarks) {
      throw new BusinessError(`Marks obtained (${parsed.marksObtained}) exceed total marks (${totalMarks})`);
    }

    await this.repo.updateSubmission(parsed.submissionId, {
      status: "graded",
      marksObtained: parsed.marksObtained,
      feedback: parsed.feedback ?? "",
      gradedBy: userId,
      gradedAt: new Date(),
    }, tenantId);

    await this.audit.log({
      action: "assignment.graded",
      userId,
      tenantId,
      entityId: parsed.submissionId,
      entityType: "assignment_submission",
      metadata: { assignmentId: submission.assignmentId, studentId: submission.studentId, marksObtained: parsed.marksObtained, totalMarks },
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_GRADED, {
      tenantId,
      assignmentId: submission.assignmentId,
      studentId: submission.studentId,
      submissionId: parsed.submissionId,
      marksObtained: parsed.marksObtained,
      totalMarks,
      gradedBy: userId,
    }, tenantId);

    // Roll the per-subject average into the marks ledger (best-effort: the
    // grade itself is already persisted above).
    try {
      await this.rollupAssignmentAverage(submission.studentId, assignment.subject, tenantId, userId);
    } catch (err) {
      logger.error("[AssignmentService] assignment average rollup failed", { metadata: { error: err, studentId: submission.studentId, subject: assignment.subject } });
    }

    const percentage = totalMarks > 0 ? Math.round((parsed.marksObtained / totalMarks) * 100) : 0;
    return { id: parsed.submissionId, marksObtained: parsed.marksObtained, totalMarks, percentage };
  }

  /** Teacher reset: graded → assigned, clearing marks/feedback so the student can resubmit. */
  async reopenSubmission(submissionId: string, tenantId: string, userId: string): Promise<void> {
    const submission = await this.repo.findSubmissionById(submissionId, tenantId);
    if (!submission) throw new NotFoundException(`Submission ${submissionId} not found`);
    if ((submission.status ?? "submitted") !== "graded") {
      throw new BusinessError("Only a graded submission can be reopened");
    }

    await this.repo.updateSubmission(submissionId, {
      status: "assigned",
      marksObtained: null,
      feedback: "",
      gradedBy: null,
      gradedAt: null,
    } as Partial<AssignmentSubmission>, tenantId);

    await this.audit.log({
      action: "assignment.reopened",
      userId,
      tenantId,
      entityId: submissionId,
      entityType: "assignment_submission",
      metadata: { assignmentId: submission.assignmentId, studentId: submission.studentId },
    });

    await eventBus.publish(EVENTS.ASSIGNMENT_UPDATED, {
      tenantId,
      assignmentId: submission.assignmentId,
      submissionId,
      reopened: true,
      updatedBy: userId,
    }, tenantId);
  }

  /**
   * Recompute the mean percentage across ALL graded submissions by this
   * student for assignments of this subject, and upsert it as one marks row
   * (term "Assignments", out of 100) so it surfaces in results/report cards.
   */
  private async rollupAssignmentAverage(studentId: string, subject: string, tenantId: string, userId: string): Promise<void> {
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student || !student.classGrade) return;

    const canonical = canonicalizeSubject(subject);
    const assignments = await this.repo.findAll(tenantId);
    const subjectAssignments = assignments.filter(
      (a: any) => canonicalizeSubject(a.subject) === canonical
    );
    if (subjectAssignments.length === 0) return;

    const percentages: number[] = [];
    for (const a of subjectAssignments) {
      const subs = await this.repo.findSubmissionsByAssignment(a.id, tenantId);
      for (const s of subs) {
        if (s.studentId === studentId && s.status === "graded" && typeof s.marksObtained === "number") {
          const total = a.totalMarks ?? 100;
          if (total > 0) percentages.push((s.marksObtained / total) * 100);
        }
      }
    }
    if (percentages.length === 0) return;

    const mean = percentages.reduce((sum, p) => sum + p, 0) / percentages.length;
    const rounded = Math.round(mean * 100) / 100;

    await this.getMarksService().saveMark({
      studentId,
      studentName: (student as any).fullName || "",
      classGrade: student.classGrade,
      section: student.section || "A",
      term: ASSIGNMENT_MARKS_TERM,
      subject: canonical,
      marksObtained: Math.round(mean),
      totalMarks: 100,
      percentage: rounded,
      grade: calculateGrade(rounded),
    }, tenantId, userId);
  }

  async getSubmissions(assignmentId: string, tenantId: string) {
    return this.repo.findSubmissionsByAssignment(assignmentId, tenantId);
  }

  async getSubmissionsForStudent(studentId: string, tenantId: string) {
    return this.repo.findSubmissionsByStudent(studentId, tenantId);
  }

  /**
   * Parent-scoped view: every assignment for the student's class+section,
   * each with the student's per-assignment status (assigned / submitted /
   * graded), late flag, and grade/feedback when graded.
   */
  async listAssignmentsForStudent(studentId: string, tenantId: string): Promise<Array<Assignment & { id: string; status: string; late: boolean; submission: (AssignmentSubmission & { id: string }) | null }>> {
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student) throw new NotFoundException(`Student ${studentId} not found`);

    const submissions = await this.repo.findSubmissionsByStudent(studentId, tenantId);
    const byAssignment = new Map<string, AssignmentSubmission & { id: string }>(
      (submissions as (AssignmentSubmission & { id: string })[]).map((s) => [s.assignmentId, s] as [string, AssignmentSubmission & { id: string }])
    );

    const all = await this.repo.findAll(tenantId);
    const mine = all.filter((a: any) =>
      formatClassLabel(a.classGrade) === formatClassLabel(student.classGrade) &&
      cleanSectionName(a.section) === cleanSectionName(student.section)
    );

    const now = new Date();
    return mine.map((a: any) => {
      const sub = byAssignment.get(a.id) ?? null;
      const status = (sub?.status ?? (sub ? "submitted" : "assigned")) as string;
      const late = sub ? isLateSubmission(a, sub, now) : false;
      return { ...a, status, late, submission: sub };
    });
  }

  async uploadSubmissionFile(file: File, tenantId: string, assignmentId: string, studentId: string): Promise<string> {
    const buffer = Buffer.from(await file.arrayBuffer());
    const fileName = `${tenantId}/submissions/${assignmentId}/${studentId}_${Date.now()}_${file.name}`;
    return this.storageRepo.uploadFile(buffer, fileName, file.type);
  }
}
