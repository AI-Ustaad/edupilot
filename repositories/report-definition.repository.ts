// repositories/report-definition.repository.ts
// Report definitions (Top 10 #10). Subcollection
// `tenants/{tenantId}/reportDefinitions` — the tenant document itself is
// the scope boundary, so a definition can never be read or written under
// the wrong tenant. All reads list the subcollection and sort/filter in
// memory (no composite indexes).

import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import type {
  ReportDefinitionDocument,
  ReportDefinitionType,
} from "@/documents/ReportDefinitionDocument";

export type ReportDefinitionInput = Omit<
  ReportDefinitionDocument,
  "id" | "createdAt" | "updatedAt" | "tenantId"
> & { tenantId?: string };

export class ReportDefinitionRepository {
  private collection(tenantId: string) {
    return adminDb.collection("tenants").doc(tenantId).collection("reportDefinitions");
  }

  async create(tenantId: string, data: ReportDefinitionInput): Promise<string> {
    const { tenantId: _ignored, ...rest } = data as any;
    const docRef = await this.collection(tenantId).add({
      ...rest,
      tenantId,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
    });
    return docRef.id;
  }

  async findById(id: string, tenantId: string): Promise<(ReportDefinitionDocument & { id: string }) | null> {
    const snap = await this.collection(tenantId).doc(id).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...(snap.data() as ReportDefinitionDocument) };
  }

  async update(id: string, data: Partial<ReportDefinitionDocument>, tenantId: string): Promise<void> {
    const docRef = this.collection(tenantId).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) throw new Error("Report definition not found");
    const { id: _id, tenantId: _tid, createdAt: _ca, ...rest } = data as any;
    await docRef.update({ ...rest, updatedAt: dbTimestamp });
  }

  async delete(id: string, tenantId: string): Promise<void> {
    await this.collection(tenantId).doc(id).delete();
  }

  /** All definitions for a tenant, newest first (sorted in memory). */
  async listByTenant(tenantId: string): Promise<(ReportDefinitionDocument & { id: string })[]> {
    const snap = await this.collection(tenantId).get();
    const rows = snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as ReportDefinitionDocument) }));
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows;
  }

  /** Definitions with scheduling switched on (filtered in memory). */
  async listScheduled(tenantId: string): Promise<(ReportDefinitionDocument & { id: string })[]> {
    const all = await this.listByTenant(tenantId);
    return all.filter(
      (d) => d.schedule?.enabled && d.schedule?.frequency && d.schedule.frequency !== "none"
    );
  }

  /** Definitions of one type (filtered in memory). */
  async listByType(
    tenantId: string,
    type: ReportDefinitionType
  ): Promise<(ReportDefinitionDocument & { id: string })[]> {
    const all = await this.listByTenant(tenantId);
    return all.filter((d) => d.type === type);
  }
}

export const reportDefinitionRepository = new ReportDefinitionRepository();
