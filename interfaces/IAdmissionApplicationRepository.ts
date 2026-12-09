// interfaces/IAdmissionApplicationRepository.ts
import type { AdmissionApplicationDocument } from "@/documents/AdmissionApplicationDocument";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";

export interface IAdmissionApplicationRepository {
  create(
    data: Omit<AdmissionApplicationDocument, "id" | "createdAt" | "updatedAt">,
    tenantId: string
  ): Promise<string>;
  update(
    id: string,
    data: Partial<AdmissionApplicationDocument>,
    tenantId: string
  ): Promise<void>;
  findById(
    id: string,
    tenantId: string
  ): Promise<(AdmissionApplicationDocument & { id: string }) | null>;
  findAll(
    tenantId: string
  ): Promise<(AdmissionApplicationDocument & { id: string })[]>;
  findByStage(
    tenantId: string,
    stage: AdmissionApplicationStage
  ): Promise<(AdmissionApplicationDocument & { id: string })[]>;
}
