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
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";
import { AppError, RateLimitException } from "@/errors/AppError";

// F1: input for the atomic parent-account creation (Auth user + parent
// document + users profile). Carries the password, which CreateParentDTO
// (the Firestore-document DTO) deliberately does not.
export interface CreateParentAccountInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  studentIds: string[];
}

// Batch 3 item 3 — the parent's OWN profile view (/parent/profile).
// Deliberately a narrow shaping of the authoritative parent document
// plus the linked students: no other parent's fields, no internal
// metadata, and only the child fields the profile list shows.
export interface ParentChildSummary {
  id: string;
  fullName: string;
  classGrade: string;
  section: string;
  rollNumber: string | number | null;
}

export interface ParentProfileView {
  name: string;
  email: string | null;
  phone: string | null;
  children: ParentChildSummary[];
}

// Batch 3 item 4 — one linked child's profile (/parent/child/[id]).
// Guardian/emergency contact comes from the student record; the health
// summary is attached by the route from HealthService after this
// ownership check has passed.
export interface ParentChildProfileView extends ParentChildSummary {
  guardian: {
    name: string | null;
    relation: string | null;
    phone: string | null;
    email: string | null;
  };
  emergencyContactPhone: string | null;
}


export class ParentsService implements IParentService {
  private audit: AuditService;
  private studentRepo: StudentRepository;
  private repository: IParentRepository;
  private authService: AuthService;

  constructor(
    parentRepo?: IParentRepository,
    studentRepo?: StudentRepository,
    authService?: AuthService,
    auditService?: AuditService
  ) {
    this.repository = parentRepo ?? new ParentsRepository();
    this.audit = auditService ?? new AuditService();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.authService = authService ?? new AuthService();
  }

  // Item D: new parent documents are stored under the Auth UID, but
  // legacy records carry the UID in `userId` under a different doc ID.
  // A findById-only lookup returned no children for those parents even
  // though the record (and its studentIds) existed. Fall back to the
  // UID lookup, tenant-checked so another tenant's record never leaks.
  private async resolveParentDoc(userId: string, tenantId: string) {
    const byId = await this.repository.findById(userId, tenantId);
    if (byId) return byId;
    const byUid = await this.repository.findByAuthUidOrEmail(userId);
    if (!byUid) return null;
    const docTenant = (byUid as any).tenantId ?? (byUid as any).schoolId;
    if (docTenant !== tenantId) return null;
    return byUid;
  }

  async getParent(userId: string, tenantId: string): Promise<ParentEntity | null> {
    const doc = await this.resolveParentDoc(userId, tenantId);
    if (!doc) return null;
    return ParentPersistenceMapper.fromFirestore(doc);
  }

  async getChildren(userId: string, tenantId: string): Promise<Student[]> {
    const parent = await this.resolveParentDoc(userId, tenantId);
    if (!parent || !parent.studentIds || parent.studentIds.length === 0) {
      return [];
    }

    const children = await this.studentRepo.batchFindByIds(tenantId, parent.studentIds);
    return children as unknown as Student[];
  }

  async getChildIds(userId: string, tenantId: string): Promise<string[]> {
    const parent = await this.resolveParentDoc(userId, tenantId);
    return parent?.studentIds || [];
  }

  async isParentOf(userId: string, studentId: string, tenantId: string): Promise<boolean> {
    const parent = await this.resolveParentDoc(userId, tenantId);
    return parent?.studentIds?.includes(studentId) ?? false;
  }

  // Batch 3 item 3 — the signed-in parent's own profile. There was no
  // parent profile/settings surface at all. The parent document is the
  // authoritative record (same resolution as getChildren, incl. the
  // legacy userId fallback); identity comes from the session UID only,
  // so a caller can never ask for another parent's profile. A document
  // stamped for a different tenant is treated as not found, so a
  // cross-tenant session never sees it. Children are the linked
  // students only, in link order, tenant-scoped by batchFindByIds.
  async getOwnProfile(userId: string, tenantId: string): Promise<ParentProfileView | null> {
    const parent: any = await this.resolveParentDoc(userId, tenantId);
    if (!parent) return null;
    const docTenant = parent.tenantId ?? parent.schoolId;
    if (docTenant && docTenant !== tenantId) return null;

    const studentIds: string[] = parent.studentIds || [];
    const students =
      studentIds.length > 0
        ? await this.studentRepo.batchFindByIds(tenantId, studentIds)
        : [];
    const byId = new Map((students as any[]).map((s) => [s.id, s]));
    const children = studentIds
      .map((id) => byId.get(id))
      .filter((s) => s && !s.deleted)
      .map((s) => this.toChildSummary(s));

    return {
      name: parent.name || parent.fullName || "",
      email: parent.email || null,
      phone: parent.phone || null,
      children,
    };
  }

  // Batch 3 item 4 — one linked child's profile. The dashboard child
  // card click did nothing; there was no child detail surface.
  // Ownership is decided by the parent document's studentIds (same
  // resolution as isParentOf, incl. the legacy userId fallback): any
  // other student ID — another family's child, another tenant's
  // student, a deleted or missing record — returns null so the route
  // answers a plain 404 and existence never leaks.
  async getOwnChild(
    userId: string,
    studentId: string,
    tenantId: string
  ): Promise<ParentChildProfileView | null> {
    if (!studentId) return null;
    const parent: any = await this.resolveParentDoc(userId, tenantId);
    if (!parent) return null;
    const docTenant = parent.tenantId ?? parent.schoolId;
    if (docTenant && docTenant !== tenantId) return null;
    if (!parent.studentIds?.includes(studentId)) return null;

    const student: any = await this.studentRepo.findById(studentId, tenantId);
    if (!student || student.deleted) return null;
    const studentTenant = student.tenantId ?? student.schoolId;
    if (studentTenant && studentTenant !== tenantId) return null;

    return {
      ...this.toChildSummary({ ...student, id: student.id || studentId }),
      guardian: {
        name: student.guardianName || null,
        relation: student.guardianRelation || null,
        phone: student.guardianPhone || null,
        email: student.guardianEmail || null,
      },
      emergencyContactPhone:
        student.emergencyContactPhone || student.emergencyContact || null,
    };
  }

  private toChildSummary(student: any): ParentChildSummary {
    return {
      id: student.id,
      fullName: student.fullName || "",
      classGrade: formatClassLabel(student.classGrade),
      section: normalizeSectionName(student.section),
      rollNumber: student.rollNumber ?? null,
    };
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

  // F1 (P0) — atomic parent-account creation.
  //
  // Root cause of the 9 Dec production failure: POST /api/v1/admin/parents
  // created the Firebase Auth user FIRST and then wrote the parent document
  // outside any error handling, with no users/{uid} profile at all. Any
  // failure after the Auth call left an orphaned Auth user (no parents doc,
  // no users doc), and the retry then failed deterministically at
  // createUser with auth/email-already-exists — the same generic
  // "Failed to create parent." toast on every attempt. And even a
  // "successful" creation left a parent who could never log in: with no
  // users doc, first parent-login minted them as "admin" (processLogin's
  // getOrCreateUser fallback) and parent-login then 403'd them
  // (role !== "parent").
  //
  // This method owns the whole account creation so the three writes stay
  // together:
  //   1. Create the Auth user (claims carry role + tenant from the start).
  //   2. Write the parent document (links students, audits, publishes).
  //   3. Write the users/{uid} profile (role "parent"), so the parent can
  //      sign in and shows up in /admin/users.
  // On any failure after step 1 the Auth user (only if created here) and
  // the parent document are rolled back best-effort, so a retry with the
  // same email is possible. When step 1 fails with
  // auth/email-already-exists, the existing Auth user is ADOPTED when it
  // is an orphan from a failed earlier attempt (no parent doc, no
  // conflicting profile) instead of failing the retry; a real duplicate
  // (parent doc exists, or the email belongs to another account) is a
  // clear 409. Known Firebase Auth failures are mapped to actionable
  // messages; anything else is logged and reported generically (T4
  // convention: details logged, never echoed).
  async createParentAccount(
    data: CreateParentAccountInput,
    tenantId: string,
    createdBy: string
  ): Promise<string> {
    let uid: string | null = null;
    let createdAuthUser = false;
    let needsProfileWrite = true;

    try {
      // 1. Create (or adopt) the Firebase Auth user.
      try {
        const created = await this.authService.createUser(data.email, data.password, {
          role: "parent",
          tenantId,
        });
        uid = created.uid;
        createdAuthUser = true;
      } catch (err: any) {
        if (err?.code === "auth/email-already-exists") {
          const adopted = await this.adoptExistingAuthUser(data.email, tenantId);
          uid = adopted.uid;
          needsProfileWrite = adopted.needsProfileWrite;
        } else {
          throw this.mapAuthCreateError(err);
        }
      }

      // 2. Parent document (links students, audits, publishes event).
      await this.createParent(
        {
          email: data.email,
          fullName: data.fullName,
          phone: data.phone,
          studentIds: data.studentIds,
          userId: uid,
        },
        tenantId,
        createdBy
      );

      // 3. users/{uid} profile, so the parent can sign in and is listed.
      if (needsProfileWrite) {
        await this.authService.createUserProfile(uid, data.email, "parent", tenantId);
      }

      return uid;
    } catch (err) {
      // Best-effort rollback: a failed attempt must never poison the next
      // retry. The parent document (if written) is removed via deleteParent
      // — which also unlinks the students — and the Auth user is revoked
      // ONLY when this call created it; an adopted pre-existing login is
      // never deleted. Rollback failures are swallowed: they must not mask
      // the original error.
      if (uid) {
        try {
          await this.deleteParent(uid, tenantId, createdBy, { revokeAuth: createdAuthUser });
        } catch {
          // ignore — the original error is what the caller must see
        }
      }
      throw err;
    }
  }

  // F1: adopt the Auth user behind an auth/email-already-exists failure.
  // Returns the uid plus whether the users profile still needs writing.
  // Throws a 409 AppError for a real duplicate; throws a 500 AppError
  // when the existing login cannot even be looked up (retryable).
  private async adoptExistingAuthUser(
    email: string,
    tenantId: string
  ): Promise<{ uid: string; needsProfileWrite: boolean }> {
    let existing: any;
    try {
      existing = await this.authService.getUserByEmail(email);
    } catch (err) {
      logger.error("[ParentsService] could not look up existing Auth user for parent adoption", {
        metadata: { error: err, email },
      });
      throw new AppError(
        "Could not verify the existing login account. Please retry.",
        500,
        "AUTH_LOOKUP_FAILED"
      );
    }
    const uid = existing.uid as string;

    // A parent document already exists for this Auth user: this is a real
    // duplicate, not an orphaned login from a failed attempt.
    const existingParent = await this.getParent(uid, tenantId);
    if (existingParent) {
      throw new AppError(
        "A parent account with this email already exists.",
        409,
        "PARENT_ALREADY_EXISTS"
      );
    }

    // The email must not belong to a different account (e.g. a staff
    // member): adopting it would silently re-role their login.
    const profile = await this.authService.findUserProfile(uid, email);
    if (profile && profile.role !== "parent") {
      throw new AppError(
        "This email already belongs to another account.",
        409,
        "EMAIL_IN_USE"
      );
    }
    if (profile && profile.tenantId && profile.tenantId !== tenantId) {
      throw new AppError(
        "This email already belongs to a parent at another school.",
        409,
        "EMAIL_IN_USE"
      );
    }

    // The Auth user survived a failed earlier attempt (its parent document
    // was never written, or was rolled back). Re-apply the parent claims
    // and continue creating the documents instead of failing the retry.
    await this.authService.setCustomUserClaims(uid, { role: "parent", tenantId });
    return { uid, needsProfileWrite: !profile || !profile.tenantId };
  }

  // F1: map Firebase Admin Auth creation failures to actionable,
  // user-safe messages. Unknown failures are logged and reported
  // generically (details logged, never echoed — T4 convention).
  private mapAuthCreateError(err: any): Error {
    switch (err?.code) {
      case "auth/operation-not-allowed":
        return new AppError(
          "Email/password sign-in is disabled for this Firebase project. Enable the Email/Password provider in Firebase Authentication, then retry.",
          400,
          "AUTH_PROVIDER_DISABLED"
        );
      case "auth/invalid-password":
        return new AppError(
          "Password must be at least 6 characters.",
          400,
          "AUTH_INVALID_PASSWORD"
        );
      case "auth/invalid-email":
        return new AppError(
          "Please enter a valid login email address.",
          400,
          "AUTH_INVALID_EMAIL"
        );
      case "auth/too-many-requests":
        return new RateLimitException("Too many attempts. Please try again later.");
      default:
        logger.error("[ParentsService] failed to create parent Auth user", {
          metadata: { error: err },
        });
        return new AppError(
          "Could not create the parent login account. Please retry.",
          500,
          "AUTH_CREATE_FAILED"
        );
    }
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

  async deleteParent(parentId: string, tenantId: string, userId: string, options?: { revokeAuth?: boolean }): Promise<void> {
    // F1: rollback of a failed createParentAccount call reuses this method
    // to remove the parent document and unlink students. revokeAuth
    // defaults to true (the DELETE route and the fresh-create rollback);
    // pass revokeAuth: false when the Auth user pre-existed the request
    // (adopted orphan retry) — its login must never be deleted.
    const revokeAuth = options?.revokeAuth ?? true;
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
    if (revokeAuth && authUid) {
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

  // Item 9 — admin parent password reset.
  //
  // Gap: the Parents Directory could create and delete portal accounts
  // but had no way to set a new password for an existing one, so a
  // parent who lost their password (e.g. the TEST parent) could not be
  // let back in — delete + recreate is unsafe because the Auth login
  // survives portal-account deletion and the same email then collides
  // with the orphaned login. This sets the credential on the EXISTING
  // Firebase Auth account instead; deletion semantics are untouched.
  //
  // Authorization (parents.update, admin-only) is enforced by the route;
  // tenant isolation is enforced HERE so no caller can reset another
  // school's parent: the parent document must belong to the admin's
  // tenant (tenantId, or the legacy schoolId alias). A document from
  // another tenant — or with no tenant stamp at all — is reported as
  // not found, exactly like a missing one, so existence never leaks
  // across tenants. The new password is forwarded to Firebase Admin
  // only: it is never stored, logged, audited, or returned.
  async resetParentPassword(
    parentId: string,
    newPassword: string,
    tenantId: string,
    resetBy: string
  ): Promise<void> {
    if (!newPassword || newPassword.length < 6) {
      throw new AppError(
        "Password must be at least 6 characters.",
        400,
        "AUTH_INVALID_PASSWORD"
      );
    }

    const parent: any = await this.repository.findById(parentId, tenantId);
    if (!parent || (parent.tenantId !== tenantId && parent.schoolId !== tenantId)) {
      throw new AppError(
        "Parent portal account not found.",
        404,
        "PARENT_NOT_FOUND"
      );
    }

    // New parents: document ID is the Auth UID. Legacy random-ID docs
    // carry the UID in userId (same resolution as deleteParent).
    const authUid = parent.userId || parentId;

    try {
      await this.authService.updateUserPassword(authUid, newPassword);
    } catch (err: any) {
      throw this.mapAuthResetError(err, parentId);
    }

    // Sign out existing sessions so the old credential stops working
    // everywhere, not just at the next login. Best-effort: the password
    // HAS changed at this point, so a revoke failure must not report
    // the reset as failed.
    try {
      await this.authService.revokeRefreshTokens(authUid);
    } catch (e) {
      logger.error(
        `[ParentsService] failed to revoke sessions after password reset for parent ${parentId}`,
        { metadata: { error: e } }
      );
    }

    // Audit the event (admin, tenant, parent account; the audit
    // repository stamps createdAt). NEVER the password.
    await this.audit.log({
      action: "parent.password_reset",
      userId: resetBy,
      tenantId,
      entityId: parentId,
      entityType: "parent",
      metadata: { authUid, email: parent.email },
    });
  }

  // Item 9: map Firebase Admin password-update failures to honest,
  // user-safe messages. A missing Auth user is reported as such (the
  // portal record exists but its login does not — nothing was changed)
  // instead of a generic failure. Unknown failures are logged and
  // reported generically (T4 convention: details logged, never echoed).
  // The password is never part of any message or log line.
  private mapAuthResetError(err: any, parentId: string): Error {
    switch (err?.code) {
      case "auth/user-not-found":
        return new AppError(
          "This parent has no login account in Firebase Authentication, so there is no password to reset. The portal record was left unchanged.",
          404,
          "PARENT_AUTH_USER_NOT_FOUND"
        );
      case "auth/invalid-password":
        return new AppError(
          "Password must be at least 6 characters.",
          400,
          "AUTH_INVALID_PASSWORD"
        );
      case "auth/too-many-requests":
        return new RateLimitException("Too many attempts. Please try again later.");
      default:
        logger.error(
          `[ParentsService] failed to reset password for parent ${parentId}`,
          { metadata: { error: err } }
        );
        return new AppError(
          "Could not reset the parent password. Please retry.",
          500,
          "AUTH_PASSWORD_RESET_FAILED"
        );
    }
  }

  async paginate(tenantId: string, page: number = 1, limit: number = 50): Promise<PaginatedResult<ParentEntity>> {
    const result = await (this.repository as ParentsRepository).paginate(tenantId, page, limit);
    return {
      ...result,
      data: result.data.map(doc => ParentPersistenceMapper.fromFirestore(doc))
    };
  }
}
