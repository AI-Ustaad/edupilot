// services/parents.service.ts
import { ParentsRepository } from "@/repositories/parents.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AuditService } from "./AuditService";
import { AuthService } from "./auth.service";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { invalidateCache } from "@/lib/cache";
import { logger } from "@/lib/logger/logger";
import type { IParentRepository } from "@/interfaces/IParentRepository";
import type { IParentService } from "@/interfaces/IParentService";
import type { ParentEntity } from "@/entities/parent.entity";
import type { CreateParentDTO, UpdateParentDTO } from "@/dto";
import type { Student } from "@/types/student";
import type { PaginatedResult } from "@/types/api";
import { ParentPersistenceMapper } from "@/lib/mappers/ParentPersistenceMapper";

export class ParentsService implements IParentService {
  private audit: AuditService;
  private studentRepo: StudentRepository;
  private repository: IParentRepository;
  private authService: AuthService;

  constructor(
    parentRepo?: IParentRepository,
    studentRepo?: StudentRepository,
    authService?: AuthService
  ) {
    this.repository = parentRepo ?? new ParentsRepository();
    this.audit = new AuditService();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.authService = authService ?? new AuthService();
  }

  async getParent(userId: string, tenantId: string): Promise<ParentEntity | null> {
    const doc = await this.repository.findById(userId, tenantId);
    if (!doc) return null;
    return ParentPersistenceMapper.fromFirestore(doc);
  }

  async getChildren(userId: string, tenantId: string): Promise<Student[]> {
    const parent = await this.repository.findById(userId, tenantId);
    if (!parent || !parent.studentIds || parent.studentIds.length === 0) {
      return [];
    }

    const children = await this.studentRepo.batchFindByIds(tenantId, parent.studentIds);
    return children as unknown as Student[];
  }

  async getChildIds(userId: string, tenantId: string): Promise<string[]> {
    const parent = await this.repository.findById(userId, tenantId);
    return parent?.studentIds || [];
  }

  async isParentOf(userId: string, studentId: string, tenantId: string): Promise<boolean> {
    const parent = await this.repository.findById(userId, tenantId);
    return parent?.studentIds?.includes(studentId) ?? false;
  }

  async createParent(data: CreateParentDTO, tenantId: string, userId: string): Promise<string> {
    const entity = ParentPersistenceMapper.fromDTO(data);
    const document = ParentPersistenceMapper.toFirestore(entity, userId);
    document.tenantId = tenantId;

    // Linking fix: when the Auth UID is known, persist the parent document
    // UNDER that UID. Every read path (getChildren / getChildIds / isParentOf)
    // looks the parent up by Auth UID as the document ID — persisting with
    // save() (random doc ID, empty userId) left a new parent seeing zero
    // children. Keep save() as the fallback when no userId is supplied.
    let parentId: string;
    if (data.userId) {
      await this.repository.setWithId(data.userId, document, tenantId);
      parentId = data.userId;
    } else {
      const savedDoc = await this.repository.save(document, tenantId);
      parentId = savedDoc.id || "";
    }

    // Link the students back to this portal account so the school-side chat
    // can open the thread for each child (it resolves the parent by
    // student.parentId). Best-effort: a failed student link must not fail
    // parent creation — the parent document itself is the source of truth.
    if (parentId) {
      for (const studentId of data.studentIds || []) {
        try {
          await this.studentRepo.update(studentId, { parentId } as any, tenantId);
        } catch (e) {
          logger.error(`[ParentsService] failed to link student ${studentId} to parent ${parentId}`, { metadata: { error: e } });
        }
      }
    }

    await this.audit.log({
      action: "parent.created",
      userId,
      tenantId,
      entityId: parentId,
      entityType: "parent",
      metadata: { email: data.email, studentIds: data.studentIds },
    });

    await invalidateCache(`dashboard:${tenantId}`);

    await eventBus.publish(EVENTS.PARENT_CREATED, {
      tenantId,
      parentId,
      email: data.email,
      studentIds: data.studentIds,
      createdBy: userId,
    }, tenantId);

    return parentId;
  }

  async updateParent(userId: string, data: UpdateParentDTO, tenantId: string, updatedBy: string): Promise<void> {
    const entity = ParentPersistenceMapper.fromDTO(data);
    const document = ParentPersistenceMapper.toFirestore(entity, updatedBy);
    
    const updatePayload: Record<string, unknown> = { ...document, updatedBy };
    Object.keys(updatePayload).forEach(key => {
      if (updatePayload[key as keyof typeof updatePayload] === undefined) {
        delete updatePayload[key as keyof typeof updatePayload];
      }
    });

    await this.repository.update(userId, updatePayload, tenantId);

    await this.audit.log({
      action: "parent.updated",
      userId: updatedBy,
      tenantId,
      entityId: userId,
      entityType: "parent",
      metadata: { updatedFields: Object.keys(data) },
    });

    await eventBus.publish(EVENTS.PARENT_UPDATED, {
      tenantId,
      parentId: userId,
      updatedBy,
    }, tenantId);
  }

  async deleteParent(parentId: string, tenantId: string, userId: string): Promise<void> {
    // Resolve the Firebase Auth UID BEFORE deleting the document: for new
    // parents the doc ID is the Auth UID; for legacy random-ID docs it is
    // the stored identity.userId field. Deleting the Firestore doc alone
    // left the login alive, so a "deleted" parent could still sign in.
    let authUid: string | null = null;
    let linkedStudentIds: string[] = [];
    try {
      const parent = await this.getParent(parentId, tenantId);
      authUid = parent?.identity?.userId || parentId;
      linkedStudentIds = parent?.relationships?.studentIds || [];
    } catch {
      authUid = parentId;
    }

    // Best-effort Auth revocation: NEVER fail the Firestore delete if the
    // Auth user is already gone (user-not-found) or the call errors.
    if (authUid) {
      try {
        await this.authService.deleteUser(authUid);
      } catch (e) {
        logger.error(`[ParentsService] failed to revoke Auth login for parent ${parentId} (uid ${authUid})`, { metadata: { error: e } });
      }
    }

    await this.repository.delete(parentId, tenantId);

    // Unlink the students so the school-side chat no longer opens a thread
    // for a revoked account. Best-effort, only where this parent is set.
    for (const studentId of linkedStudentIds) {
      try {
        const student = await this.studentRepo.findById(studentId, tenantId);
        if ((student as any)?.parentId === authUid) {
          await this.studentRepo.update(studentId, { parentId: null } as any, tenantId);
        }
      } catch (e) {
        logger.error(`[ParentsService] failed to unlink student ${studentId} from deleted parent ${parentId}`, { metadata: { error: e } });
      }
    }

    await this.audit.log({
      action: "parent.deleted",
      userId,
      tenantId,
      entityId: parentId,
      entityType: "parent",
    });

    await invalidateCache(`dashboard:${tenantId}`);

    await eventBus.publish(EVENTS.PARENT_DELETED, {
      tenantId,
      parentId,
      deletedBy: userId,
    }, tenantId);
  }

  async paginate(tenantId: string, page: number = 1, limit: number = 50): Promise<PaginatedResult<ParentEntity>> {
    const result = await (this.repository as ParentsRepository).paginate(tenantId, page, limit);
    return {
      ...result,
      data: result.data.map(doc => ParentPersistenceMapper.fromFirestore(doc))
    };
  }
}
