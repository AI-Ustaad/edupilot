// interfaces/IAdmissionsPortalService.ts
import type {
  AdmissionApplication,
  AdmissionApplicationStage,
  PublicApplicationInput,
  PublicApplicationStatus,
} from "@/entities/admission-application.entity";

export interface EnrollApplicationResult {
  application: AdmissionApplication;
  studentId: string;
}

export interface IAdmissionsPortalService {
  submitApplication(
    tenantId: string,
    input: PublicApplicationInput
  ): Promise<AdmissionApplication>;
  getPublicStatus(
    tenantId: string,
    applicationId: string
  ): Promise<PublicApplicationStatus | null>;
  getApplication(
    tenantId: string,
    applicationId: string
  ): Promise<AdmissionApplication | null>;
  listApplications(
    tenantId: string,
    stage?: AdmissionApplicationStage
  ): Promise<AdmissionApplication[]>;
  moveStage(
    tenantId: string,
    applicationId: string,
    toStage: AdmissionApplicationStage,
    userId: string
  ): Promise<AdmissionApplication>;
  addNote(
    tenantId: string,
    applicationId: string,
    text: string,
    userId: string,
    authorName?: string
  ): Promise<AdmissionApplication>;
  deleteApplication(
    tenantId: string,
    applicationId: string,
    userId: string
  ): Promise<void>;
  enroll(
    tenantId: string,
    applicationId: string,
    userId: string
  ): Promise<EnrollApplicationResult>;
}
