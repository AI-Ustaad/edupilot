// repositories/instalment-plan.repository.ts
// Instalment plans (feature #3). Top-level collection `instalment_plans`,
// tenant-scoped by the `tenantId` field. Single-field equality queries
// only, remaining filter/sort in memory (same discipline as
// alert-delivery.repository.ts).
import { BaseRepository } from "./base.repository";
import type { InstalmentPlanDocument } from "@/documents/PaymentTransactionDocument";

const MAX_LIST_SCAN = 200;

export class InstalmentPlanRepository extends BaseRepository<InstalmentPlanDocument> {
  constructor() {
    super("instalment_plans");
  }

  async findActiveByFeeId(
    feeId: string,
    tenantId: string
  ): Promise<(InstalmentPlanDocument & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as InstalmentPlanDocument) }));
    return rows.find((r) => r.feeId === feeId && r.status === "active") ?? null;
  }

  async listByTenant(
    tenantId: string,
    filters?: { feeId?: string; studentId?: string; status?: string }
  ): Promise<(InstalmentPlanDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    let rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as InstalmentPlanDocument) }));
    if (filters?.feeId) rows = rows.filter((r) => r.feeId === filters.feeId);
    if (filters?.studentId) rows = rows.filter((r) => r.studentId === filters.studentId);
    if (filters?.status) rows = rows.filter((r) => r.status === filters.status);
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows;
  }

  async listActiveByTenant(tenantId: string): Promise<(InstalmentPlanDocument & { id: string })[]> {
    return this.listByTenant(tenantId, { status: "active" });
  }
}
