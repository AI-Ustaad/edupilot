// repositories/exam-term.repository.ts
import { BaseRepository } from "./base.repository";
import type { IExamTermRepository } from "@/interfaces/IExamTermRepository";

/**
 * T11: exam_terms collection. Only the cross-module sync in
 * ConfigurationService.saveAndPublishConfiguration writes here
 * (it used to query + add via adminDb).
 */
export class ExamTermRepository extends BaseRepository<Record<string, any>> implements IExamTermRepository {
  constructor() {
    super("exam_terms");
  }

  async ensureExamTerm(tenantId: string, name: string, academicYearId: string): Promise<void> {
    const existing = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("name", "==", name)
      .get();
    if (!existing.empty) return;
    await this.db.collection(this.collectionName).add({
      name,
      academicYearId,
      tenantId,
      createdAt: new Date().toISOString(),
    });
  }
}
