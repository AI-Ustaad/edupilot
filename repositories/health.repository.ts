// repositories/health.repository.ts
// Health records repository (Top 10 feature #4). Collection
// `student_health_records`, document ID = studentId (one record per
// student). Same single-field-query discipline as AlertDeliveryRepository:
// no composite where(), in-memory sort, so no new Firestore index needed.

import { BaseRepository, serializeDoc } from "./base.repository";
import type { HealthRecordDocument } from "@/documents/HealthRecordDocument";
import type { IHealthRepository } from "@/interfaces/IHealthRepository";

const MAX_LIST_SCAN = 500;

export class HealthRepository extends BaseRepository<HealthRecordDocument> implements IHealthRepository {
  constructor() {
    super("student_health_records");
  }

  /** The student's record, or null. Doc ID is the studentId. */
  async findByStudentId(studentId: string, tenantId: string): Promise<(HealthRecordDocument & { id: string }) | null> {
    return this.findById(studentId, tenantId);
  }

  /** Upsert the student's record (doc ID = studentId, so never duplicates). */
  async saveForStudent(
    studentId: string,
    data: Omit<HealthRecordDocument, "id" | "createdAt" | "updatedAt">,
    tenantId: string
  ): Promise<void> {
    await this.setWithId(studentId, data, tenantId);
  }

  /** All health records for a tenant, newest first (sorted in memory). */
  async listByTenant(tenantId: string): Promise<(HealthRecordDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs.map((doc) => serializeDoc<HealthRecordDocument>(doc));
    rows.sort((a, b) => {
      const ta = new Date((a as any).updatedAt ?? (a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).updatedAt ?? (b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows;
  }

  /** Records for a set of students, via direct doc gets (no query). */
  async findByStudentIds(
    studentIds: string[],
    tenantId: string
  ): Promise<(HealthRecordDocument & { id: string })[]> {
    const out: (HealthRecordDocument & { id: string })[] = [];
    for (const studentId of studentIds) {
      const rec = await this.findByStudentId(studentId, tenantId);
      if (rec) out.push(rec);
    }
    return out;
  }

  async deleteForStudent(studentId: string, tenantId: string): Promise<void> {
    await this.delete(studentId, tenantId);
  }
}

export const healthRepository = new HealthRepository();
