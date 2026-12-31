// services/behavior.service.ts
import { BehaviorRepository } from "@/repositories/behavior.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { RecordBehaviorSchema } from "@/validators/teacher";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { invalidateCache } from "@/lib/cache";
import type { IBehaviorRepository } from "@/interfaces/IBehaviorRepository";
import type { BehaviorLog } from "@/types/teacher";
import type { IBehaviorService } from "@/interfaces/IBehaviorService";

export class BehaviorService implements IBehaviorService {
  private audit: AuditService;
  private validation: ValidationService;
  private studentRepo: StudentRepository;

  constructor(private repo: IBehaviorRepository = new BehaviorRepository()) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.studentRepo = new StudentRepository();
  }

  async recordBehavior(data: unknown, tenantId: string, userId: string): Promise<{ success: boolean; duplicate?: boolean; log?: BehaviorLog & { id: string } }> {
    const parsed = this.validation.validateOrThrow(RecordBehaviorSchema, data);

    // B14 (N15) — idempotency: a retried submit carrying the same client key
    // must not create a second log, double-count points, or write a second
    // audit entry. Return success without any further writes.
    if (parsed.idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(parsed.idempotencyKey, tenantId);
      if (existing) {
        return { success: true, duplicate: true, log: existing as BehaviorLog & { id: string } };
      }
    }

    // Verify student exists and belongs to tenantId
    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) {
      throw new Error(`Student ${parsed.studentId} not found or unauthorized for tenant`);
    }

    const logId = await this.repo.create({
      studentId: parsed.studentId,
      points: parsed.points,
      reason: parsed.reason,
      recordedBy: userId,
      tenantId,
      // Firestore rejects `undefined` values — only store the key when present.
      ...(parsed.idempotencyKey ? { idempotencyKey: parsed.idempotencyKey } : {}),
    }, tenantId);
    await invalidateCache(`behavior:${tenantId}:${parsed.studentId}`);

    // Update student's total behavior points via repository
    const currentPoints = (student as any).behaviorPoints || 0;
    await this.studentRepo.update(parsed.studentId, { behaviorPoints: currentPoints + parsed.points } as any, tenantId);

    await this.audit.log({
      action: "behavior.recorded",
      userId,
      tenantId,
      entityId: parsed.studentId,
      entityType: "behavior_log",
      metadata: { points: parsed.points, reason: parsed.reason, idempotencyKey: parsed.idempotencyKey },
    });

    await eventBus.publish(EVENTS.BEHAVIOR_RECORDED, {
      tenantId,
      studentId: parsed.studentId,
      points: parsed.points,
      reason: parsed.reason,
      recordedBy: userId,
    }, tenantId);

    // Audit 31: return the created log so the client can show it in
    // Behavior History immediately, without depending on a refetch.
    return {
      success: true,
      log: {
        id: logId,
        studentId: parsed.studentId,
        points: parsed.points,
        reason: parsed.reason,
        recordedBy: userId,
        tenantId,
        createdAt: new Date().toISOString(),
      } as unknown as BehaviorLog & { id: string },
    };
  }

  async getBehaviorLogs(studentId: string, tenantId: string): Promise<(BehaviorLog & { id: string })[]> {
    return this.repo.findByStudent(studentId, tenantId, 20);
  }

  // Delete one behavior log and reverse the points it added to the
  // student's total, so the total stays honest after the entry is gone
  // (recordBehavior adds log.points to behaviorPoints; deleting must
  // subtract the same amount — including for negative-point logs, where
  // subtracting a negative restores the deducted point).
  async deleteBehaviorLog(logId: string, tenantId: string, userId: string): Promise<void> {
    const log = await this.repo.findById(logId, tenantId);
    if (!log) {
      throw new Error(`Behavior log ${logId} not found or unauthorized for tenant`);
    }

    await this.repo.delete(logId, tenantId);

    const student = await this.studentRepo.findById(log.studentId, tenantId);
    if (student) {
      const currentPoints = (student as any).behaviorPoints || 0;
      await this.studentRepo.update(log.studentId, { behaviorPoints: currentPoints - Number(log.points || 0) } as any, tenantId);
    }

    await invalidateCache(`behavior:${tenantId}:${log.studentId}`);

    await this.audit.log({
      action: "behavior.deleted",
      userId,
      tenantId,
      entityId: logId,
      entityType: "behavior_log",
      metadata: { studentId: log.studentId, points: log.points, reason: log.reason },
    });

    await eventBus.publish(EVENTS.BEHAVIOR_DELETED, {
      tenantId,
      studentId: log.studentId,
      logId,
      points: log.points,
      deletedBy: userId,
    }, tenantId);
  }
}
