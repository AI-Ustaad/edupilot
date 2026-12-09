// repositories/admission-application.repository.ts
import { BaseRepository } from "./base.repository";
import type { AdmissionApplicationDocument } from "@/documents/AdmissionApplicationDocument";
import type { IAdmissionApplicationRepository } from "@/interfaces/IAdmissionApplicationRepository";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";

export class AdmissionApplicationRepository
  extends BaseRepository<AdmissionApplicationDocument>
  implements IAdmissionApplicationRepository
{
  constructor() {
    super("admission_applications");
  }

  async findByStage(
    tenantId: string,
    stage: AdmissionApplicationStage
  ): Promise<(AdmissionApplicationDocument & { id: string })[]> {
    const all = await this.findAll(tenantId);
    return all.filter((doc) => doc.stage === stage);
  }
}

export const admissionApplicationRepository = new AdmissionApplicationRepository();
