// services/AdmissionsPortalService.ts
//
// Online admissions portal + CRM (Top 10 feature #9).
//
// Public side: parents submit an application (no login) and track it by
// application ID. Admin side: a CRM pipeline moves applications through
// new -> contacted -> documents -> approved -> enrolled, with notes per
// stage. Enrolment reuses the existing student-creation flow:
// StudentService.create (same call the staff OCR-admission page makes
// after extraction) — so the new student gets a roll number (B23
// smallest-missing), an initial fee record and a roster section, exactly
// like any other admission.
//
// Safety rules (see tests in __tests__/services/admissions-portal.test.ts):
// - "enrolled" is reachable ONLY from "approved", and ONLY through
//   enroll() — moveStage() to "enrolled" is refused.
// - Rejected / enrolled are terminal.
// - The public status view never exposes guardian contact details.
import { randomUUID } from "crypto";
import { AdmissionApplicationRepository } from "@/repositories/admission-application.repository";
import type { IAdmissionApplicationRepository } from "@/interfaces/IAdmissionApplicationRepository";
import type { AdmissionApplicationDocument } from "@/documents/AdmissionApplicationDocument";
import {
  isValidStageTransition,
  toPublicApplicationStatus,
} from "@/entities/admission-application.entity";
import type {
  AdmissionApplication,
  AdmissionApplicationStage,
  PublicApplicationInput,
  PublicApplicationStatus,
} from "@/entities/admission-application.entity";
import type {
  EnrollApplicationResult,
  IAdmissionsPortalService,
} from "@/interfaces/IAdmissionsPortalService";
import { PublicApplicationSchema, InquirySchema } from "@/validators/admission/AdmissionApplicationValidator";
import { ZodError } from "zod";
import { ValidationError } from "@/errors";
import { StudentService } from "@/services/StudentService";
import { BusinessError } from "@/errors";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";
import { nowISO } from "@/lib/date";
import { logger } from "@/lib/logger/logger";

type StoredApplication = AdmissionApplicationDocument & { id: string };

function toEntity(doc: StoredApplication): AdmissionApplication {
  return {
    id: doc.id,
    tenantId: doc.tenantId || "",
    applicationId: doc.applicationId || doc.id,
    studentFirstName: doc.studentFirstName || "",
    studentLastName: doc.studentLastName || "",
    dateOfBirth: doc.dateOfBirth || "",
    gender: doc.gender || "Male",
    guardianName: doc.guardianName || "",
    guardianRelation: doc.guardianRelation || "Guardian",
    guardianPhone: doc.guardianPhone || "",
    guardianEmail: doc.guardianEmail || "",
    classAppliedFor: doc.classAppliedFor || "",
    previousSchool: doc.previousSchool || "",
    address: doc.address || "",
    source: doc.source || "public-portal",
    followUpDate: doc.followUpDate ?? null,
    stage: doc.stage || "new",
    notes: Array.isArray(doc.notes) ? doc.notes : [],
    studentId: doc.studentId ?? null,
    enrolledAt: doc.enrolledAt ?? null,
    submittedAt:
      typeof doc.submittedAt === "string"
        ? doc.submittedAt
        : doc.createdAt
          ? String(doc.createdAt)
          : nowISO(),
    updatedAt:
      typeof doc.updatedAt === "string"
        ? doc.updatedAt
        : typeof doc.submittedAt === "string"
          ? doc.submittedAt
          : nowISO(),
    updatedBy: doc.updatedBy ?? null,
  };
}

export class AdmissionsPortalService implements IAdmissionsPortalService {
  private repository: IAdmissionApplicationRepository;
  private studentService: Pick<StudentService, "create">;

  constructor(
    repository?: IAdmissionApplicationRepository,
    studentService?: Pick<StudentService, "create">
  ) {
    this.repository = repository ?? new AdmissionApplicationRepository();
    this.studentService = studentService ?? new StudentService();
  }

  async submitApplication(
    tenantId: string,
    input: PublicApplicationInput
  ): Promise<AdmissionApplication> {
    // Defence in depth: the public route validates too, but the service
    // never trusts its caller — a bad phone/email must fail here as well.
    const validated = PublicApplicationSchema.parse(input);

    const now = nowISO();
    const id = await this.repository.create(
      {
        tenantId,
        studentFirstName: validated.studentFirstName,
        studentLastName: validated.studentLastName || "",
        dateOfBirth: validated.dateOfBirth || "",
        gender: validated.gender || "Male",
        guardianName: validated.guardianName,
        guardianRelation: validated.guardianRelation || "Guardian",
        guardianPhone: validated.guardianPhone,
        guardianEmail: validated.guardianEmail,
        classAppliedFor: formatClassLabel(validated.classAppliedFor),
        previousSchool: validated.previousSchool || "",
        address: validated.address || "",
        source: "public-portal",
        stage: "new",
        notes: [],
        studentId: null,
        enrolledAt: null,
        submittedAt: now,
      },
      tenantId
    );

    const created = await this.repository.findById(id, tenantId);
    if (!created) {
      throw new BusinessError("Application could not be saved. Please try again.");
    }
    return toEntity({ ...created, applicationId: created.id });
  }

  /** Gap point 4: admin-created inquiry (walk-in/phone/WhatsApp/referral). */
  async createInquiry(
    tenantId: string,
    input: PublicApplicationInput & { source?: string; followUpDate?: string | null }
  ): Promise<AdmissionApplication> {
    let validated;
    try {
      validated = InquirySchema.parse(input);
    } catch (err) {
      if (err instanceof ZodError) {
        throw new ValidationError(err.errors.map((e) => e.message).join(", "));
      }
      throw err;
    }
    const sources = ["public-portal", "walk-in", "phone", "whatsapp", "facebook", "referral", "other"];
    const now = nowISO();
    const id = await this.repository.create(
      {
        tenantId,
        studentFirstName: validated.studentFirstName,
        studentLastName: validated.studentLastName || "",
        dateOfBirth: validated.dateOfBirth || "",
        gender: validated.gender || "Male",
        guardianName: validated.guardianName,
        guardianRelation: validated.guardianRelation || "Guardian",
        guardianPhone: validated.guardianPhone,
        guardianEmail: validated.guardianEmail,
        classAppliedFor: formatClassLabel(validated.classAppliedFor),
        previousSchool: validated.previousSchool || "",
        address: validated.address || "",
        source: sources.includes(input.source || "") ? input.source! : "walk-in",
        followUpDate: input.followUpDate || null,
        stage: "new",
        notes: [],
        studentId: null,
        enrolledAt: null,
        submittedAt: now,
      },
      tenantId
    );
    const created = await this.repository.findById(id, tenantId);
    if (!created) throw new BusinessError("Inquiry could not be saved. Please try again.");
    return toEntity({ ...created, applicationId: created.id });
  }

  /** Gap point 4: set/clear follow-up date + source on an application. */
  async updateCrmFields(
    tenantId: string,
    applicationId: string,
    fields: { followUpDate?: string | null; source?: string },
    userId: string
  ): Promise<AdmissionApplication> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc) throw new BusinessError(`Application ${applicationId} not found`);
    const patch: any = { updatedBy: userId };
    if (fields.followUpDate !== undefined) patch.followUpDate = fields.followUpDate || null;
    if (fields.source) patch.source = fields.source;
    await this.repository.update(applicationId, patch, tenantId);
    const updated = await this.repository.findById(applicationId, tenantId);
    if (!updated) throw new BusinessError(`Application ${applicationId} not found`);
    return toEntity(updated);
  }

  async getPublicStatus(
    tenantId: string,
    applicationId: string
  ): Promise<PublicApplicationStatus | null> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc || doc.isDeleted) return null;
    return toPublicApplicationStatus(toEntity(doc));
  }

  async getApplication(
    tenantId: string,
    applicationId: string
  ): Promise<AdmissionApplication | null> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc || doc.isDeleted) return null;
    return toEntity(doc);
  }

  async listApplications(
    tenantId: string,
    stage?: AdmissionApplicationStage
  ): Promise<AdmissionApplication[]> {
    const docs = stage
      ? await this.repository.findByStage(tenantId, stage)
      : await this.repository.findAll(tenantId);
    return docs
      .filter((doc) => !doc.isDeleted)
      .map(toEntity)
      .sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""));
  }

  async moveStage(
    tenantId: string,
    applicationId: string,
    toStage: AdmissionApplicationStage,
    userId: string
  ): Promise<AdmissionApplication> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    const current = toEntity(doc);

    // Same stage: no-op, no write.
    if (current.stage === toStage) return current;

    // Enrolment is not a plain stage move: it must create the student
    // first. Forcing it through enroll() is what keeps "enrolled"
    // meaning "has a student record".
    if (toStage === "enrolled") {
      throw new BusinessError(
        "An application can only become enrolled through the enroll action, which creates the student record."
      );
    }

    if (!isValidStageTransition(current.stage, toStage)) {
      throw new BusinessError(
        `Cannot move application from ${current.stage} to ${toStage}`
      );
    }

    await this.repository.update(
      applicationId,
      { stage: toStage, updatedBy: userId },
      tenantId
    );
    const updated = await this.repository.findById(applicationId, tenantId);
    if (!updated) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    return toEntity(updated);
  }

  async addNote(
    tenantId: string,
    applicationId: string,
    text: string,
    userId: string,
    authorName?: string
  ): Promise<AdmissionApplication> {
    const trimmed = String(text || "").trim();
    if (!trimmed) {
      throw new BusinessError("Note must not be empty");
    }
    if (trimmed.length > 2000) {
      throw new BusinessError("Note is too long");
    }

    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    const current = toEntity(doc);

    const note = {
      id: randomUUID(),
      text: trimmed,
      stage: current.stage,
      authorId: userId,
      ...(authorName ? { authorName } : {}),
      createdAt: nowISO(),
    };

    await this.repository.update(
      applicationId,
      { notes: [...current.notes, note], updatedBy: userId },
      tenantId
    );
    const updated = await this.repository.findById(applicationId, tenantId);
    if (!updated) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    return toEntity(updated);
  }

  /** Soft-delete an inquiry/application (admin CRM cleanup). Enrolled
   *  applications are refused — a student record exists for them. */
  async deleteApplication(
    tenantId: string,
    applicationId: string,
    userId: string
  ): Promise<void> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc || doc.isDeleted) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    if (doc.stage === "enrolled" || doc.studentId) {
      throw new BusinessError(
        "An enrolled application cannot be deleted because a student record exists for it."
      );
    }
    await this.repository.update(
      applicationId,
      { isDeleted: true, deletedAt: nowISO(), deletedBy: userId, updatedBy: userId },
      tenantId
    );
  }

  async enroll(
    tenantId: string,
    applicationId: string,
    userId: string
  ): Promise<EnrollApplicationResult> {
    const doc = await this.repository.findById(applicationId, tenantId);
    if (!doc) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }
    const current = toEntity(doc);

    // The pipeline gate: only an approved application may enrol. Any
    // other stage — new, contacted, documents, rejected, enrolled —
    // is refused, so "enrolled" always implies prior approval.
    if (current.stage !== "approved") {
      throw new BusinessError(
        `Only an approved application can be enrolled (current stage: ${current.stage})`
      );
    }

    // Reuse the existing student-creation flow (same call the staff
    // OCR-admission page makes): roll number, initial fee record,
    // section roster and STUDENT_CREATED event all come along.
    const createdStudent = await this.studentService.create(
      {
        fullName: `${current.studentFirstName} ${current.studentLastName}`.trim(),
        dob: current.dateOfBirth || undefined,
        gender: current.gender,
        classGrade: current.classAppliedFor,
        section: "A",
        guardianName: current.guardianName,
        guardianPhone: current.guardianPhone,
        guardianEmail: current.guardianEmail,
        email: current.guardianEmail,
        phone: current.guardianPhone,
        address: current.address || "",
        status: "Active",
        admissionStatus: "approved",
      } as any,
      tenantId,
      userId
    );

    const studentId =
      (createdStudent as any)?.studentId || (createdStudent as any)?.id || "";
    if (!studentId) {
      throw new BusinessError("Student could not be created for this application");
    }

    await this.repository.update(
      applicationId,
      {
        stage: "enrolled",
        studentId,
        enrolledAt: nowISO(),
        updatedBy: userId,
      },
      tenantId
    );

    const updated = await this.repository.findById(applicationId, tenantId);
    if (!updated) {
      throw new BusinessError(`Application ${applicationId} not found`);
    }

    logger.info("[AdmissionsPortal] Application enrolled", {
      metadata: { tenantId, applicationId, studentId },
    });

    return { application: toEntity(updated), studentId };
  }
}
