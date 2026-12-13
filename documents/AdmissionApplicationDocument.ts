// documents/AdmissionApplicationDocument.ts
import type {
  AdmissionApplicationStage,
  ApplicationNote,
} from "@/entities/admission-application.entity";

export interface AdmissionApplicationDocument {
  id?: string;
  tenantId?: string;
  applicationId?: string;
  studentFirstName: string;
  studentLastName: string;
  dateOfBirth: string;
  gender: "Male" | "Female" | "Other";
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  classAppliedFor: string;
  previousSchool: string;
  address: string;
  source: string;
  followUpDate?: string | null;
  stage: AdmissionApplicationStage;
  notes: ApplicationNote[];
  studentId?: string | null;
  enrolledAt?: string | null;
  submittedAt?: any;
  updatedAt?: any;
  updatedBy?: string | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedBy?: string | null;
  createdAt?: any;
  schoolId?: string;
  [key: string]: any;
}
