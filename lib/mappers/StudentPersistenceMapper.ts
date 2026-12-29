// mappers/StudentPersistenceMapper.ts
import { FieldValue } from "firebase-admin/firestore";
import type { StudentDocument } from "@/documents/StudentDocument";
import type { StudentEntity, StudentStatus } from "@/entities/student.entity";
import type { CreateStudentDTO } from "@/dto/CreateStudentDTO";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { normalizePersonName } from "@/lib/utils/normalization";

export class StudentPersistenceMapper {
  
  /**
   * DTO -> Domain Entity
   */
  static fromDTO(dto: Partial<CreateStudentDTO>): Partial<StudentEntity> {
    return {
      identity: {
        admissionNumber: dto.identity?.admissionNumber || "",
        rollNumber: dto.identity?.rollNumber ? Number(dto.identity.rollNumber) : undefined,
        cnicOrBForm: dto.identity?.cnicOrBForm,
      },
      personal: {
        // Student-name follow-up to B22: normalise the stored name so a
        // lowercase entry can never be saved again ("jane doe" ->
        // "Jane Doe"). Same shared normaliser as the staff mapper.
        firstName: normalizePersonName(dto.personal?.firstName || ""),
        lastName: normalizePersonName(dto.personal?.lastName || ""),
        gender: (dto.personal?.gender || "Male") as "Male" | "Female" | "Other",
        dateOfBirth: dto.personal?.dateOfBirth,
        avatarUrl: dto.personal?.avatarUrl,
      },
      academic: {
        campusId: dto.academic?.campusId || "",
        classId: dto.academic?.classId || "",
        sectionId: dto.academic?.sectionId || "A",
        admissionDate: dto.academic?.admissionDate || "",
      },
      parentReferences: {
        primaryParentId: dto.parentReferences?.primaryParentId,
        emergencyContactPhone: dto.parentReferences?.emergencyContactPhone,
      },
      contacts: dto.contacts,
      guardian: dto.guardian,
      medical: dto.medical,
      demographics: dto.demographics,
      status: dto.status as StudentStatus,
      // Round 3: carry explicit monthlyFee (0 included) DTO -> entity,
      // otherwise toFirestore omits it and reads default to Rs 5,000.
      ...((dto as any).monthlyFee !== undefined ? { monthlyFee: Number((dto as any).monthlyFee) } : {}),
      ...((dto as any).admissionStatus !== undefined ? { admissionStatus: (dto as any).admissionStatus } : {}),
      metadata: {
        version: dto.metadata?.version || 1,
        source: dto.metadata?.source,
      }
    };
  }

  /**
   * Domain Entity -> Firestore Document
   */
  static toFirestore(entity: Partial<StudentEntity>, userId: string): StudentDocument {
    return {
      admissionNumber: entity.identity?.admissionNumber || "",
      rollNumber: entity.identity?.rollNumber ? String(entity.identity.rollNumber) : "",
      cnic: entity.identity?.cnicOrBForm || "",
      
      // B22 follow-up: the derived fullName is the stored value — normalise
      // it here so no write path can ever store a lowercase name again.
      fullName: normalizePersonName(`${entity.personal?.firstName} ${entity.personal?.lastName ?? ""}`.trim()),
      gender: entity.personal?.gender,
      dob: entity.personal?.dateOfBirth || "",
      photoBase64: entity.personal?.avatarUrl || "",
      
      classGrade: formatClassLabel(entity.academic?.classId || (entity as any).classGrade),
      section: cleanSectionName(entity.academic?.sectionId || (entity as any).section || "A"),
      admissionDate: entity.academic?.admissionDate,

      // Per-student monthly fee. Guarded: Firestore rejects undefined values,
      // so the key is omitted entirely when the entity carries no fee.
      ...((entity as any).monthlyFee !== undefined ? { monthlyFee: Number((entity as any).monthlyFee) } : {}),
      
      phone: entity.contacts?.phone || "",
      email: entity.contacts?.email || "",
      address: entity.contacts?.address || "",
      
      guardianName: entity.guardian?.name || "",
      guardianRelation: entity.guardian?.relation || "",
      guardianPhone: entity.guardian?.phone || "",
      emergencyContactPhone: entity.parentReferences?.emergencyContactPhone || entity.guardian?.phone || "",
      
      bloodGroup: entity.medical?.bloodGroup || "",
      medicalConditions: entity.medical?.conditions || "",
      
      religion: entity.demographics?.religion || "",
      nationality: entity.demographics?.nationality || "",
      previousSchool: entity.demographics?.previousSchool || "",
      
      status: entity.status || "Active",
      admissionStatus: (entity as any).admissionStatus || ((entity.status?.toLowerCase() === "active" || !entity.status) ? "approved" : "pending"),
      primaryParentId: entity.parentReferences?.primaryParentId || null,
      
      metadata: {
        version: entity.metadata?.version || 1,
        createdBy: userId,
        updatedBy: userId,
        source: entity.metadata?.source || "web",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }
    };
  }

  /**
   * Firestore Document -> Domain Entity
   */
  static fromFirestore(doc: StudentDocument): StudentEntity {
    // B22 follow-up: display a legacy stored lowercase name title-cased
    // ("jane doe" -> "Jane Doe") — the stored value corrects itself
    // on the next edit-save, exactly as the staff mapper does.
    const fullName = normalizePersonName(doc.fullName || "");
    const firstName = fullName.split(" ")[0] || "";
    const lastName = fullName.split(" ").slice(1).join(" ") || "";
    const rawStatus = (doc.status as StudentStatus) || "Active";
    const normStatus = (String(rawStatus).toLowerCase() === "active" || !doc.status) ? "Active" : rawStatus;
    const admissionStatus = (doc as any).admissionStatus || (normStatus.toLowerCase() === "active" ? "approved" : "pending");
    const classGrade = formatClassLabel(doc.classGrade);
    const section = cleanSectionName(doc.section || "A");

    return {
      studentId: doc.id || "",
      id: doc.id || "", // Legacy compat
      
      identity: {
        admissionNumber: doc.admissionNumber || "",
        rollNumber: doc.rollNumber ? Number(doc.rollNumber) : undefined,
        cnicOrBForm: doc.cnic,
      },
      personal: {
        firstName: firstName,
        lastName: lastName,
        gender: doc.gender ? (doc.gender as "Male" | "Female" | "Other") : "Male",
        dateOfBirth: doc.dob,
        avatarUrl: doc.photoBase64,
      },
      academic: {
        campusId: doc.tenantId || "",
        classId: classGrade,
        sectionId: section,
        admissionDate: doc.admissionDate || "",
      },
      parentReferences: {
        primaryParentId: doc.primaryParentId,
        emergencyContactPhone: doc.emergencyContactPhone,
      },
      contacts: {
        phone: doc.phone,
        email: doc.email,
        address: doc.address,
      },
      guardian: {
        name: doc.guardianName,
        relation: doc.guardianRelation,
        phone: doc.guardianPhone,
      },
      medical: {
        bloodGroup: doc.bloodGroup,
        conditions: doc.medicalConditions,
      },
      demographics: {
        religion: doc.religion,
        nationality: doc.nationality,
        previousSchool: doc.previousSchool,
      },
      status: normStatus,
      admissionStatus,
      
      runtimeRelations: {
        activeFeeInvoices: [],
        recentAttendanceState: null,
      },
      
      metadata: {
        version: doc.metadata?.version ?? 1,
        source: doc.metadata?.source ?? "web",
        createdBy: doc.metadata?.createdBy,
        updatedBy: doc.metadata?.updatedBy,
        createdAt: doc.metadata?.createdAt,
        updatedAt: doc.metadata?.updatedAt,
      },
      
      comments: doc.comments,

      // Legacy Compatibility Fields
      fullName: fullName,
      fatherName: doc.guardianName || "",
      classGrade: classGrade,
      section: section,
      phone: doc.phone || "",
      email: doc.email || "",
      address: doc.address || "",
      guardianName: doc.guardianName || "",
      guardianPhone: doc.guardianPhone || "",
      // Guardian email (feature #2): stored flat by StudentService.update so
      // the Parents Directory and the alert recipient resolution can read
      // it; falls back to the student email field for older records.
      guardianEmail: (doc as any).guardianEmail || doc.email || "",
      // Per-student monthly fee (read path: previously never mapped, so the
      // edit modal always fell back to the 5000 default on reload).
      monthlyFee: (doc as any).monthlyFee !== undefined ? Number((doc as any).monthlyFee) : undefined,
      bloodGroup: doc.bloodGroup || "",
      medicalConditions: doc.medicalConditions || "",
      dob: doc.dob || "",
      gender: doc.gender || "Male",
      photoBase64: doc.photoBase64 || "",
      religion: doc.religion || "",
      nationality: doc.nationality || "",
      previousSchool: doc.previousSchool || "",
      admissionNumber: doc.admissionNumber || "",
      rollNumber: doc.rollNumber || undefined,
      cnic: doc.cnic || "",
      primaryParentId: doc.primaryParentId || null,
      tenantId: doc.tenantId || "",
      createdAt: doc.metadata?.createdAt,
      updatedAt: doc.metadata?.updatedAt,
    } as StudentEntity;
  }
}
