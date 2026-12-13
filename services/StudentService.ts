// services/StudentService.ts
import { CreateStudentSchema } from "@/dto/CreateStudentDTO";
import type { CreateStudentDTO, UpdateStudentDTO } from "@/dto";
import { StudentPersistenceMapper } from "@/lib/mappers/StudentPersistenceMapper";
import { BusinessError, ValidationError } from "@/errors";
import { validateGuardianEmail, validateGuardianEmailForUpdate } from "@/lib/validation/contact";
import { SubscriptionLimitException } from "@/errors/AppError";
import { StudentRepository } from "@/repositories/student.repository";
import { AttendanceRepository } from "@/repositories/attendance.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { MarksRepository } from "@/repositories/marks.repository";
import { BehaviorRepository } from "@/repositories/behavior.repository";
import { SectionRepository } from "@/repositories/section.repository";
import { InvoiceRepository } from "@/repositories/invoice.repository";
import { FirestoreCascadeStore } from "@/repositories/cascade-store.repository";
import type { CascadeStore } from "@/lib/deletion/cascade";
import type { IStudentRepository } from "@/interfaces/IStudentRepository";
import type { IStudentService } from "@/interfaces/IStudentService";
import type { StudentEntity, Student360Aggregate, StudentComment, TimelineEntry } from "@/entities/student.entity";
import type { StudentAnalytics } from "@/types/student";
import type { PaginatedResult } from "@/types/api";
import { randomUUID } from "crypto";
import { nowISO } from "@/lib/date";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { select360TermMarks } from "@/lib/aggregations/shared-metrics";
import { invalidateCache } from "@/lib/cache";
import { findSmallestMissingRollNumber } from "@/lib/students/rollNumbers";
import { cascadeDeleteStudent } from "@/lib/deletion/cascade";
import { normalizePersonName } from "@/lib/utils/normalization";
import { computeStudentAttendanceStats } from "@/lib/attendance/student-attendance";

/**
 * T11: cross-module repositories StudentService reaches through instead
 * of adminDb. All optional with real defaults, so existing callers
 * (and tests that construct with fewer args) are unaffected. The fees /
 * attendance / marks repos here serve the create/update cascades; the
 * student360 read path keeps its own student360Sources seam.
 */
export interface StudentCrossModuleDeps {
  fees: Pick<FeesRepository, "create" | "updateByStudent">;
  sections: Pick<SectionRepository, "ensureSection">;
  attendance: Pick<AttendanceRepository, "updateByStudent">;
  marks: Pick<MarksRepository, "updateByStudent">;
  invoices: Pick<InvoiceRepository, "updateByStudent">;
  cascadeStore: CascadeStore;
}

function normalizeCreateStudentInput(data: any): CreateStudentDTO {
  const rawClass = data?.academic?.classId || data?.classGrade || data?.className || data?.classId || "Class 10";
  const rawSection = data?.academic?.sectionId || data?.section || data?.sectionId || "A";

  if (data?.personal && data?.academic) {
    return {
      ...data,
      academic: {
        ...data.academic,
        classId: rawClass,
        sectionId: rawSection,
      },
      status: data.status || "Active",
      admissionStatus: data.admissionStatus || ((data.status?.toLowerCase() === "active" || !data.status) ? "approved" : "pending"),
    } as CreateStudentDTO;
  }
  const rawName = (data?.fullName || data?.name || "").trim();
  const nameParts = rawName ? rawName.split(" ") : ["Student"];
  const firstName = nameParts[0] || "Student";
  const lastName = nameParts.slice(1).join(" ") || undefined;

  return {
    identity: {
      admissionNumber: data?.admissionNumber || `ADM-${Date.now()}`,
      rollNumber: data?.rollNumber !== undefined ? String(data.rollNumber) : undefined,
      cnicOrBForm: data?.cnic || data?.cnicOrBForm || "",
    },
    personal: {
      firstName,
      lastName,
      dateOfBirth: data?.dob || data?.dateOfBirth,
      gender: (data?.gender === "Female" || data?.gender === "Other") ? data.gender : "Male",
      avatarUrl: data?.avatarUrl || data?.photoBase64 || "",
    },
    academic: {
      campusId: data?.campusId || "main",
      classId: rawClass,
      sectionId: rawSection,
      admissionDate: data?.admissionDate || new Date().toISOString().split("T")[0],
    },
    parentReferences: {
      primaryParentId: data?.parentId || data?.primaryParentId || null,
      emergencyContactPhone: data?.guardianPhone || data?.emergencyContactPhone || data?.phone || "",
    },
    contacts: {
      phone: data?.phone || data?.guardianPhone || "",
      email: data?.email || data?.guardianEmail || "",
      address: data?.address || "",
    },
    guardian: {
      name: data?.guardianName || data?.fatherName || "",
      relation: data?.guardianRelation || "Guardian",
      phone: data?.guardianPhone || data?.phone || "",
    },
    status: data?.status || "Active",
    admissionStatus: data?.admissionStatus || ((data?.status?.toLowerCase() === "active" || !data?.status) ? "approved" : "pending"),
    monthlyFee: data?.monthlyFee === undefined || data?.monthlyFee === null || data?.monthlyFee === "" ? 0 : Number(data.monthlyFee) || 0,
  } as CreateStudentDTO;
}

type Student360DataSources = {
  attendance: Pick<AttendanceRepository, "findByStudentId">;
  fees: Pick<FeesRepository, "findByStudent">;
  marks: Pick<MarksRepository, "findByStudent">;
  behavior: Pick<BehaviorRepository, "findByStudent">;
};

export class StudentService implements IStudentService {
  private repository: IStudentRepository;
  private readonly student360Sources: Student360DataSources;
  private readonly crossModule: StudentCrossModuleDeps;

  constructor(repository?: IStudentRepository, student360Sources?: Student360DataSources, crossModule?: Partial<StudentCrossModuleDeps>) {
    this.repository = repository ?? new StudentRepository();
    this.student360Sources = student360Sources ?? {
      attendance: new AttendanceRepository(),
      fees: new FeesRepository(),
      marks: new MarksRepository(),
      behavior: new BehaviorRepository(),
    };
    this.crossModule = {
      fees: crossModule?.fees ?? new FeesRepository(),
      sections: crossModule?.sections ?? new SectionRepository(),
      attendance: crossModule?.attendance ?? new AttendanceRepository(),
      marks: crossModule?.marks ?? new MarksRepository(),
      invoices: crossModule?.invoices ?? new InvoiceRepository(),
      cascadeStore: crossModule?.cascadeStore ?? new FirestoreCascadeStore(),
    };
  }

  // B23: smallest unused roll number for the tenant (gap-filling). Rolls
  // are one school-wide sequence, so the next admission reuses the lowest
  // free number (e.g. #45 after its holder was deleted) instead of
  // max+1, which would leave the gap forever.
  async getNextRollNumber(tenantId: string): Promise<number> {
    if (typeof (this.repository as any).findAllRollNumbers === "function") {
      const used = await (this.repository as any).findAllRollNumbers(tenantId);
      return findSmallestMissingRollNumber(used ?? []);
    }
    return 1;
  }

  async create(data: CreateStudentDTO | any, tenantId: string, userId: string): Promise<StudentEntity> {
    const normalizedInput = normalizeCreateStudentInput(data);

    // Guardian email is REQUIRED (feature #2 follow-up, 8 Dec 2026):
    // parent alerts can only reach a parent when an email is on file.
    // Validate BEFORE the Zod parse — a ZodError would surface as a 500,
    // while a missing/invalid email must be a 400 with a clear message.
    const emailCheck = validateGuardianEmail(
      (data as any)?.guardianEmail || (data as any)?.email || normalizedInput.contacts?.email || ""
    );
    if (emailCheck.error) {
      throw new ValidationError(emailCheck.error);
    }
    const guardianEmail = emailCheck.value;

    // Store the trimmed, validated email — a value typed with surrounding
    // spaces must not fail the schema's email check downstream.
    normalizedInput.contacts = { ...normalizedInput.contacts, email: guardianEmail };

    const validatedDTO = CreateStudentSchema.parse(normalizedInput);

    // B23: roll numbers are never left blank — a new admission without an
    // explicit roll number receives the smallest unused roll number for
    // the school, so a deleted student's number is reused by the next
    // admission instead of leaving a permanent gap. Explicitly provided
    // roll numbers are kept as-is (the duplicate check below guards
    // them); existing students are never renumbered.
    const providedRoll = validatedDTO.identity?.rollNumber;
    if (providedRoll === undefined || providedRoll === null || String(providedRoll).trim() === "") {
      validatedDTO.identity = {
        ...validatedDTO.identity,
        rollNumber: String(await this.getNextRollNumber(tenantId)),
      };
    }

    const entity = StudentPersistenceMapper.fromDTO(validatedDTO);
    const document = StudentPersistenceMapper.toFirestore(entity, userId);

    // Guardian email (feature #2): the flat field is set from the
    // validated effective email (guardianEmail or email — the Add form
    // sends `email`), so the Parents Directory and the parent-alert
    // recipient resolution can read it directly.
    (document as any).guardianEmail = guardianEmail;

    if (document.rollNumber && typeof this.repository.findByRollNumber === "function") {
      const rollNum = typeof document.rollNumber === "string" ? document.rollNumber : String(document.rollNumber);
      const existing = await this.repository.findByRollNumber(
        rollNum,
        tenantId,
        document.classGrade,
        document.section
      );
      if (existing) {
        throw new BusinessError(
          `Student with roll number ${rollNum} already exists in ${document.classGrade || "class"} Section ${document.section || ""}`.trim()
        );
      }
    }

    const savedDoc = await this.repository.save({
      ...document,
      tenantId,
    }, tenantId);
    
    const createdEntity = StudentPersistenceMapper.fromFirestore(savedDoc);
    const studentId = createdEntity.studentId || savedDoc.id || "";

    // 100% Cross-Module Sync: Provision Initial Fee Record
    // (T11: via FeesRepository.create, never adminDb.)
    try {
      const monthlyFee = (data as any)?.monthlyFee !== undefined && (data as any)?.monthlyFee !== null && (data as any)?.monthlyFee !== "" ? Number((data as any).monthlyFee) || 0 : 0;
      // Fee 0 / not set: NO auto fee record — never an invented Rs 5,000
      // pending (13 Dec write-test). Staff add fees via Fee Entry.
      if (monthlyFee > 0) {
      const initialFee = {
        studentId,
        studentName: document.fullName || `${document.firstName || ""} ${document.lastName || ""}`.trim(),
        rollNumber: document.rollNumber ? (Number(document.rollNumber) || document.rollNumber) : undefined,
        classGrade: document.classGrade || "General",
        section: document.section || "A",
        feeMonth: new Date().toLocaleString("en-US", { month: "long", year: "numeric" }),
        amountPaid: 0,
        amount: monthlyFee,
        status: "Pending",
        paymentMethod: "Pending",
        dueDate: new Date(Date.now() + 15 * 86400000).toISOString().split("T")[0],
        tenantId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await this.crossModule.fees.create(initialFee as any, tenantId);
      }
    } catch (err) {
      logger.warn("[StudentService] Could not provision initial fee profile", { metadata: { studentId, err } });
    }

    // 100% Cross-Module Sync: Roster Class/Section verification
    // (T11: via SectionRepository.ensureSection, never adminDb.)
    try {
      if (document.classGrade) {
        await this.crossModule.sections.ensureSection(tenantId, document.classGrade, document.section || "A", userId);
      }
    } catch (err) {
      logger.warn("[StudentService] Could not ensure section roster existence", { metadata: { studentId, err } });
    }

    eventBus.publish(EVENTS.STUDENT_CREATED, {
      tenantId,
      studentId,
      studentData: {
        firstName: document.firstName,
        lastName: document.lastName,
        fullName: document.fullName,
        classGrade: document.classGrade,
        section: document.section,
      },
      userId,
      createdBy: userId,
    }, tenantId);

    return createdEntity;
  }

  async update(tenantId: string, studentId: string, data: UpdateStudentDTO | any, userId: string): Promise<StudentEntity | null> {
    const existing = await this.repository.findById(studentId, tenantId);
    if (!existing) return null;

    // Support flat inputs alongside nested DTO
    const flatFullName = (data as any).fullName || (data as any).name;
    const flatRoll = (data as any).rollNumber;
    const flatClass = (data as any).classGrade || (data as any).className;
    const flatSection = (data as any).section;
    const flatGuardianName = (data as any).guardianName || (data as any).fatherName;
    const flatGuardianPhone = (data as any).guardianPhone;
    const flatGuardianEmail = (data as any).guardianEmail;
    const flatEmail = (data as any).email || flatGuardianEmail;
    const flatPhone = (data as any).phone || flatGuardianPhone;
    const flatAddress = (data as any).address;
    const flatDob = (data as any).dob;
    const flatGender = (data as any).gender;
    const flatStatus = (data as any).status;
    const flatMonthlyFee = (data as any).monthlyFee;

    const current = StudentPersistenceMapper.fromFirestore(existing);
    const merged = {
      identity: {
        ...current.identity,
        ...(data.identity || {}),
        ...(flatRoll !== undefined ? { rollNumber: Number(flatRoll) || flatRoll } : {}),
      },
      personal: {
        ...current.personal,
        ...(data.personal || {}),
        ...(flatFullName ? {
          firstName: flatFullName.split(" ")[0],
          lastName: flatFullName.split(" ").slice(1).join(" ") || undefined
        } : {}),
        ...(flatDob ? { dateOfBirth: flatDob } : {}),
        ...(flatGender ? { gender: flatGender } : {}),
      },
      academic: {
        ...current.academic,
        ...(data.academic || {}),
        ...(flatClass ? { classId: flatClass } : {}),
        ...(flatSection ? { sectionId: flatSection } : {}),
      },
      parentReferences: {
        ...current.parentReferences,
        ...(data.parentReferences || {}),
        ...(flatGuardianPhone ? { emergencyContactPhone: flatGuardianPhone } : {}),
      },
      contacts: {
        ...current.contacts,
        ...(data.contacts || {}),
        ...(flatPhone ? { phone: flatPhone } : {}),
        ...(flatEmail ? { email: flatEmail } : {}),
        ...(flatAddress ? { address: flatAddress } : {}),
      },
      guardian: {
        ...current.guardian,
        ...(data.guardian || {}),
        ...(flatGuardianName ? { name: flatGuardianName } : {}),
        ...(flatGuardianPhone ? { phone: flatGuardianPhone } : {}),
      },
      medical: { ...current.medical, ...(data.medical || {}) },
      demographics: { ...current.demographics, ...(data.demographics || {}) },
      status: flatStatus ?? data.status ?? current.status,
      metadata: { ...current.metadata, ...(data.metadata || {}) },
    };

    // Guardian email on EDIT (10 Dec 2026 re-audit #9, grandfather rule):
    // the requirement applies to NEW students only. An edit supplies an
    // email only when the edit itself provides one; otherwise the stored
    // value is kept — even when it is empty (real records exist with no
    // guardian email, and the old "required on every save" rule blocked
    // every edit of it unless the admin invented an address). A non-empty
    // supplied email must still be valid. `merged.contacts.email` is NOT
    // a supplied value: it carries the stored email through the merge.
    const suppliedEmail =
      flatGuardianEmail || flatEmail || (data as any)?.contacts?.email || "";
    const storedEmail =
      (existing as any).guardianEmail || (existing as any).email || "";
    const updateEmailCheck = validateGuardianEmailForUpdate(suppliedEmail, storedEmail);
    if (updateEmailCheck.error) {
      throw new ValidationError(updateEmailCheck.error);
    }
    const guardianEmail = updateEmailCheck.value;

    // B23: a live student without a roll number ("N/A" in the list) gets
    // the smallest unused roll number on their next edit, unless the edit
    // itself provides one. Never renumbers a student who already has one.
    const existingRoll = (existing as any).rollNumber;
    const hasRoll = existingRoll !== undefined && existingRoll !== null && String(existingRoll).trim() !== "";
    const updateProvidesRoll = flatRoll !== undefined && flatRoll !== null && String(flatRoll).trim() !== "";
    if (!hasRoll && !updateProvidesRoll) {
      merged.identity = {
        ...merged.identity,
        rollNumber: String(await this.getNextRollNumber(tenantId)),
      };
    }

    const entity = StudentPersistenceMapper.fromDTO(merged);
    const document = StudentPersistenceMapper.toFirestore(entity, userId);
    document.metadata = {
      ...existing.metadata,
      ...document.metadata,
      createdAt: existing.metadata?.createdAt,
    };

    // Explicitly retain flat top-level fields for backwards/cross-module compatibility
    // B22 follow-up: the raw flat name must not bypass the mapper's
    // normalisation — an edit would otherwise re-store "ahmed shah".
    if (flatFullName) document.fullName = normalizePersonName(flatFullName);
    if (flatRoll !== undefined) document.rollNumber = String(flatRoll);
    if (flatClass) document.classGrade = flatClass;
    else if (existing.classGrade) document.classGrade = existing.classGrade;
    if (flatSection) document.section = flatSection;
    else if (existing.section) document.section = existing.section;

    if (flatRoll !== undefined && typeof this.repository.findByRollNumber === "function" && (String(flatRoll) !== String(existing.rollNumber) || (flatClass && flatClass !== existing.classGrade) || (flatSection && flatSection !== existing.section))) {
      const rollNum = String(flatRoll);
      const targetClass = document.classGrade || existing.classGrade;
      const targetSec = document.section || existing.section;
      const conflict = await this.repository.findByRollNumber(rollNum, tenantId, targetClass, targetSec);
      if (conflict && conflict.id !== studentId) {
        throw new BusinessError(
          `Student with roll number ${rollNum} already exists in ${targetClass || "class"} Section ${targetSec || ""}`.trim()
        );
      }
    }
    if (flatGuardianName) document.guardianName = flatGuardianName;
    if (flatGuardianPhone) document.guardianPhone = flatGuardianPhone;
    // Guardian email (feature #2 follow-up): the validated effective
    // email is always persisted — flat `guardianEmail` for the Parents
    // Directory / alert recipient resolution, and `email` for the
    // contacts mapping — so an edit can never leave the record without
    // a reachable parent email.
    (document as any).guardianEmail = guardianEmail;
    document.email = guardianEmail;
    if (flatPhone) document.phone = flatPhone;
    if (flatAddress) document.address = flatAddress;
    if (flatDob) document.dob = flatDob;
    if (flatGender) document.gender = flatGender;
    if (flatStatus) document.status = flatStatus;
    if (flatMonthlyFee !== undefined) (document as any).monthlyFee = Number(flatMonthlyFee);

    const updatePayload: Record<string, unknown> = { ...document, updatedBy: userId, updatedAt: new Date() };
    Object.keys(updatePayload).forEach(key => {
      if (updatePayload[key as keyof typeof updatePayload] === undefined) {
        delete updatePayload[key as keyof typeof updatePayload];
      }
    });

    await this.repository.update(studentId, updatePayload as Parameters<IStudentRepository["update"]>[1], tenantId);

    // 100% Cross-Module Cascading Updates (Fees, Attendance, Marks, Invoices)
    await this.cascadeStudentUpdates(tenantId, studentId, {
      fullName: document.fullName,
      rollNumber: document.rollNumber,
      classGrade: document.classGrade,
      section: document.section,
    });

    const updated = await this.getById(tenantId, studentId);

    eventBus.publish(EVENTS.STUDENT_UPDATED, {
      tenantId,
      studentId,
      updates: updatePayload,
    }, tenantId);

    return updated;
  }

  private async cascadeStudentUpdates(
    tenantId: string,
    studentId: string,
    updates: {
      fullName?: string;
      rollNumber?: string | number;
      classGrade?: string;
      section?: string;
    }
  ): Promise<void> {
    const patchData: Record<string, any> = {};
    if (updates.fullName) {
      patchData.studentName = updates.fullName;
      patchData.fullName = updates.fullName;
    }
    if (updates.rollNumber !== undefined) {
      patchData.rollNumber = updates.rollNumber;
    }
    if (updates.classGrade) {
      patchData.classGrade = updates.classGrade;
      patchData.className = updates.classGrade;
    }
    if (updates.section) {
      patchData.section = updates.section;
    }

    if (Object.keys(patchData).length === 0) return;

    // T11: every collection is reached through its repository's
    // updateByStudent helper, never adminDb. The per-collection patch
    // shapes are exactly the ones the old inline code built — fees
    // take a numeric rollNumber and no section; attendance/marks take
    // the raw rollNumber plus section; invoices take name + class only.
    // (One difference: the old code skipped a doc whose query-doc ref
    // had no update() — the helper instead updates via a real doc ref,
    // and skips a doc only if that update itself fails.)

    // 1. Cascade to fees
    try {
      const docPatch: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (patchData.studentName) docPatch.studentName = patchData.studentName;
      if (patchData.rollNumber !== undefined) docPatch.rollNumber = Number(patchData.rollNumber) || patchData.rollNumber;
      if (patchData.classGrade) docPatch.classGrade = patchData.classGrade;
      await this.crossModule.fees.updateByStudent(tenantId, studentId, docPatch);
    } catch (err) {
      logger.warn("[StudentService] Could not cascade fees update", { metadata: { studentId, err } });
    }

    // 2. Cascade to attendance
    try {
      const docPatch: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (patchData.studentName) docPatch.studentName = patchData.studentName;
      if (patchData.rollNumber !== undefined) docPatch.rollNumber = patchData.rollNumber;
      if (patchData.classGrade) docPatch.classGrade = patchData.classGrade;
      if (patchData.section) docPatch.section = patchData.section;
      await this.crossModule.attendance.updateByStudent(tenantId, studentId, docPatch);
    } catch (err) {
      logger.warn("[StudentService] Could not cascade attendance update", { metadata: { studentId, err } });
    }

    // 3. Cascade to marks
    try {
      const docPatch: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (patchData.studentName) docPatch.studentName = patchData.studentName;
      if (patchData.rollNumber !== undefined) docPatch.rollNumber = patchData.rollNumber;
      if (patchData.classGrade) docPatch.classGrade = patchData.classGrade;
      if (patchData.section) docPatch.section = patchData.section;
      await this.crossModule.marks.updateByStudent(tenantId, studentId, docPatch);
    } catch (err) {
      logger.warn("[StudentService] Could not cascade marks update", { metadata: { studentId, err } });
    }

    // 4. Cascade to invoices
    try {
      const docPatch: Record<string, any> = { updatedAt: new Date().toISOString() };
      if (patchData.studentName) docPatch.studentName = patchData.studentName;
      if (patchData.classGrade) docPatch.classGrade = patchData.classGrade;
      await this.crossModule.invoices.updateByStudent(tenantId, studentId, docPatch);
    } catch (err) {
      logger.warn("[StudentService] Could not cascade invoices update", { metadata: { studentId, err } });
    }
  }

  async getById(tenantId: string, studentId: string): Promise<StudentEntity | null> {
    const doc = await this.repository.findById(studentId, tenantId);
    if (!doc) return null;
    return StudentPersistenceMapper.fromFirestore(doc);
  }

  async paginate(tenantId: string, page: number, limit: number): Promise<PaginatedResult<StudentEntity>> {
    const result = await this.repository.paginate(tenantId, page, limit);
    return {
      ...result,
      data: result.data.map(doc => StudentPersistenceMapper.fromFirestore(doc))
    };
  }

  async advancedFilter(tenantId: string, filter: import("@/types/student").StudentFilter): Promise<PaginatedResult<StudentEntity>> {
    const result = await this.repository.advancedFilter(tenantId, filter);
    return {
      ...result,
      data: result.data.map((doc: any) => StudentPersistenceMapper.fromFirestore(doc))
    };
  }

  async delete(tenantId: string, studentId: string, userId?: string): Promise<void> {
    await this.repository.delete(studentId, tenantId);

    // N28: deleting the student must not leave orphans — cascade to the
    // student's fee, invoice, attendance, marks, behavior and leave records
    // and unlink the guardian link (the cascade never throws; a failing
    // step only logs a warning and is visible in the returned counts).
    // T11: the cascade runs against the injected CascadeStore, not a db.
    const cascade = await cascadeDeleteStudent(this.crossModule.cascadeStore, tenantId, studentId);
    logger.info("[StudentService] Cascade delete completed", {
      metadata: { tenantId, studentId, cascade },
    });

    await invalidateCache(`students:${tenantId}`).catch(() => {});
    await invalidateCache(`dashboard:${tenantId}`).catch(() => {});

    eventBus.publish(EVENTS.STUDENT_DELETED, {
      tenantId,
      studentId,
      studentData: { studentId, cascade },
    }, tenantId);
  }

  async hardDelete(tenantId: string, studentId: string, userId: string): Promise<void> {
    await this.repository.delete(studentId, tenantId);

    // N28: same cascade as delete() — the admin delete route reaches here.
    // T11: the cascade runs against the injected CascadeStore, not a db.
    const cascade = await cascadeDeleteStudent(this.crossModule.cascadeStore, tenantId, studentId);
    logger.info("[StudentService] Cascade delete completed", {
      metadata: { tenantId, studentId, cascade },
    });

    eventBus.publish(EVENTS.STUDENT_DELETED, {
      tenantId,
      studentId,
      studentData: { studentId, cascade },
    }, tenantId);
  }

  async approveAdmission(tenantId: string, studentId: string, userId: string): Promise<void> {
    await this.repository.update(studentId, {
      admissionStatus: "approved",
      updatedBy: userId,
      updatedAt: new Date()
    }, tenantId);

    const studentDoc = await this.repository.findById(studentId, tenantId);
    const studentData = {
      fullName: studentDoc?.fullName || studentDoc?.firstName || "",
      classGrade: studentDoc?.classGrade || "",
      section: studentDoc?.section || "",
      admissionNumber: studentDoc?.admissionNumber,
      rollNumber: studentDoc?.rollNumber,
    };

    await eventBus.publish(EVENTS.ADMISSION_APPROVED, {
      tenantId,
      studentId,
      studentData,
      approvedBy: userId,
      userId,
    }, tenantId);

    await eventBus.publish(EVENTS.STUDENT_ENROLLED, {
      tenantId,
      studentId,
      studentData,
      approvedBy: userId,
      userId,
    }, tenantId);
  }

  async rejectAdmission(tenantId: string, studentId: string, userId: string): Promise<void> {
    await this.repository.update(studentId, {
      admissionStatus: "rejected",
      updatedBy: userId,
      updatedAt: new Date()
    }, tenantId);
  }

  async student360(tenantId: string, studentId: string): Promise<Student360Aggregate | null> {
    const student = await this.getById(tenantId, studentId);
    if (!student) return null;

    const [attendanceRecords, feeRecords, marks, behaviorLogs, timeline] = await Promise.all([
      Promise.resolve(this.student360Sources.attendance.findByStudentId(tenantId, studentId)).catch((err) => {
        logger.warn("Student 360: Attendance fetch failed, defaulting to empty", { tenantId, studentId, error: err?.message });
        return [];
      }),
      Promise.resolve(this.student360Sources.fees.findByStudent(tenantId, studentId)).catch((err) => {
        logger.warn("Student 360: Fees fetch failed, defaulting to empty", { tenantId, studentId, error: err?.message });
        return [];
      }),
      Promise.resolve(this.student360Sources.marks.findByStudent(tenantId, studentId)).catch((err) => {
        logger.warn("Student 360: Marks fetch failed, defaulting to empty", { tenantId, studentId, error: err?.message });
        return [];
      }),
      Promise.resolve(this.student360Sources.behavior.findByStudent(studentId, tenantId)).catch((err) => {
        logger.warn("Student 360: Behavior fetch failed, defaulting to empty", { tenantId, studentId, error: err?.message });
        return [];
      }),
      Promise.resolve(this.getTimeline(tenantId, studentId)).catch((err) => {
        logger.warn("Student 360: Timeline fetch failed, defaulting to empty", { tenantId, studentId, error: err?.message });
        return [];
      }),
    ]);

    const safeAttendance = Array.isArray(attendanceRecords) ? attendanceRecords : [];
    const safeFees = Array.isArray(feeRecords) ? feeRecords : [];
    const safeMarks = Array.isArray(marks) ? marks : [];
    // 10 Dec 2026 re-audit #11 — the strip is term-scoped to the ledger's
    // default term ("Final Exams" when present), NOT a recency race across
    // terms: an older-term English 85 with a newer updatedAt used to beat
    // the Final Exams 88 the ledger shows. See select360TermMarks.
    const dedupedMarks = select360TermMarks(safeMarks);
    const safeBehavior = Array.isArray(behaviorLogs) ? behaviorLogs : [];
    const safeTimeline = Array.isArray(timeline) ? timeline : [];

    // Item 5: percentage = (Present + Late) / marked records, the
    // existing definition — but null when there are no records, never
    // an invented 100%. See lib/attendance/student-attendance.ts.
    const attendanceStats = computeStudentAttendanceStats(safeAttendance);

    // 100% Cross-Module Shared Metrics Fee Resolution
    const mappedFees = safeFees.map((f: any) => {
      const isPaid = (f.status || f.financial?.status || "").toString().toLowerCase() === "paid";
      const paid = Number(f.amountPaid || f.financial?.amountPaid || 0);
      const assessed = Number(f.amount || f.totalAmount || f.financial?.amount || (paid > 0 ? paid : ((student as any).monthlyFee || 0)));
      const actualPaid = isPaid ? (paid > 0 ? paid : assessed) : 0;
      const status = isPaid ? "Paid" : "Pending";
      return {
        ...f,
        amount: assessed,
        totalAmount: assessed,
        amountPaid: actualPaid,
        amountDue: Math.max(0, assessed - actualPaid),
        status,
        feeMonth: f.feeMonth || f.financial?.feeMonth || "",
      };
    });

    // T1-followup: no synthetic fee record. A student with no fee records
    // has no fees — records is [] and the totals below are 0. The old code
    // fabricated a `fee_<id>_nov_2026` Pending record with an invented
    // month, amount and student-name fallback.
    const finalFees = mappedFees;

    const totalDue = finalFees.reduce((sum, f) => sum + f.amount, 0);
    const totalPaid = finalFees.reduce((sum, f) => sum + f.amountPaid, 0);
    const outstanding = Math.max(0, totalDue - totalPaid);

    const markPercentages = dedupedMarks.map((mark) => {
      if (!mark) return 0;
      const supplied = Number(mark.percentage);
      if (Number.isFinite(supplied)) return supplied;
      const total = Number(mark.totalMarks) || 0;
      return total > 0 ? ((Number(mark.marksObtained) || 0) / total) * 100 : 0;
    });
    const markAverage = markPercentages.length > 0
      ? Math.round(markPercentages.reduce((sum, percentage) => sum + percentage, 0) / markPercentages.length)
      : 0;

    const incidents = safeBehavior.filter((log) => log && Number(log.points) < 0).length;

    return {
      student: {
        ...student,
        id: student.studentId || student.id!,
      },
      attendance: { ...attendanceStats, records: safeAttendance },
      fees: { totalDue, totalPaid, outstanding, records: finalFees },
      marks: { exams: dedupedMarks, average: markAverage, trend: "stable", records: dedupedMarks },
      behavior: { logs: safeBehavior, incidents },
      transport: null,
      hostel: null,
      timeline: safeTimeline,
      aiSummary: "",
    };
  }

  async addComment(tenantId: string, studentId: string, comment: string, userId: string): Promise<void> {
    const student = await this.getById(tenantId, studentId);
    
    if (!student) {
      throw new BusinessError(`Student with ID ${studentId} not found`);
    }

    const commentData: StudentComment = {
      id: randomUUID(),
      comment,
      commentedBy: userId,
      commentedAt: nowISO(),
      type: 'comment'
    };

    const existingComments = student.comments || [];
    
    await this.repository.update(studentId, {
      comments: [...existingComments, commentData],
      updatedBy: userId,
      updatedAt: new Date()
    }, tenantId);
  }

  // Delete one report comment from the student document. Mirrors
  // addComment: the comments array is read via getById (fromFirestore maps
  // doc.comments) and written back whole via repository.update, so the
  // comment disappears from every list that reads student.comments
  // (teacher report-comments page, report card preview).
  async removeComment(tenantId: string, studentId: string, commentId: string, userId: string): Promise<void> {
    const student = await this.getById(tenantId, studentId);

    if (!student) {
      throw new BusinessError(`Student with ID ${studentId} not found`);
    }

    const existingComments = student.comments || [];
    const remaining = existingComments.filter((c) => c.id !== commentId);

    if (remaining.length === existingComments.length) {
      throw new BusinessError(`Comment with ID ${commentId} not found`);
    }

    await this.repository.update(studentId, {
      comments: remaining,
      updatedBy: userId,
      updatedAt: new Date()
    }, tenantId);
  }

  async promote(tenantId: string, studentIds: string[], newClass: string, newSection: string, academicYear: string, userId: string) {
    if (!studentIds || studentIds.length === 0) {
      return { success: true, promoted: 0, errors: [] as string[] };
    }
    const errors: string[] = [];
    const existing = await this.repository.batchFindByIds(tenantId, studentIds);
    const existingMap = new Map<string, any>(existing.map((s: any) => [s.id, s]));

    const validIds: string[] = [];
    for (const id of studentIds) {
      const student = existingMap.get(id);
      if (!student || (student as any).tenantId !== tenantId) {
        errors.push(`Student ${id} not found or unauthorized for tenant`);
      } else {
        validIds.push(id);
      }
    }

    if (validIds.length > 0) {
      await this.repository.bulkUpdate(tenantId, validIds, {
        classGrade: newClass,
        section: newSection,
        ...(academicYear ? { academicYear } : {}),
        updatedAt: new Date().toISOString() as any,
        updatedBy: userId,
      });

      await eventBus.publish(EVENTS.STUDENT_PROMOTED, {
        tenantId,
        studentIds: validIds,
        newClass,
        newClassGrade: newClass,
        newSection,
        academicYear,
        promotedBy: userId,
        userId,
      }, tenantId);
    }

    return { success: errors.length === 0, promoted: validIds.length, errors };
  }

  async archive(tenantId: string, studentId: string, userId: string): Promise<void> {
    await this.repository.update(studentId, { status: "archived", updatedBy: userId }, tenantId);
  }

  async restore(tenantId: string, studentId: string, userId: string): Promise<void> {
    await this.repository.restore(studentId, tenantId);
  }

  async getTimeline(tenantId: string, studentId: string): Promise<TimelineEntry[]> {
    return this.repository.timeline(tenantId, studentId);
  }

  async bulkImport(tenantId: string, data: unknown[], userId: string): Promise<{ success: boolean; imported: number }> {
    return { success: true, imported: data.length };
  }

  async bulkCreate(tenantId: string, students: unknown[], userId: string) {
    const results: any[] = [];
    for (const studentData of students) {
      try {
        const created = await this.create(studentData as CreateStudentDTO, tenantId, userId);
        results.push({ success: true, id: created.studentId });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Unknown error";
        results.push({ success: false, error: message });
      }
    }
    return { 
      success: true, 
      created: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      results 
    };
  }

  async analytics(tenantId: string): Promise<StudentAnalytics> {
    return this.getAnalytics(tenantId);
  }

  async count(tenantId: string): Promise<number> {
    return this.repository.count(tenantId);
  }

  async countByClass(tenantId: string): Promise<Record<string, number>> {
    return this.repository.countByClass(tenantId);
  }

  async checkSubscriptionLimit(
    tenantId: string,
    maxStudents: number,
    addingCount: number = 1
  ): Promise<void> {
    const currentCount = await this.count(tenantId);
    if (currentCount + addingCount > maxStudents) {
      throw new SubscriptionLimitException(
        `Student limit reached (${maxStudents}). Current: ${currentCount}, adding: ${addingCount}. Please upgrade your plan.`
      );
    }
  }

  async getAnalytics(tenantId: string): Promise<StudentAnalytics> {
    return this.repository.studentAnalytics(tenantId);
  }

  async getRiskData(tenantId: string): Promise<any[]> {
    const docs = await this.repository.findAll(tenantId);
    const risky = docs.filter(doc => {
      const status = doc.status || (doc.deleted ? "archived" : "active");
      return ["suspended", "dropped", "archived"].includes(status) || doc.deleted;
    });
    return risky.map(doc => StudentPersistenceMapper.fromFirestore(doc));
  }
}
