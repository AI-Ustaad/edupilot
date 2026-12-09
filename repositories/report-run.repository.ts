// repositories/report-run.repository.ts
// Run log for the report builder (Top 10 #10). Top-level collection
// `report_runs`, tenant-scoped by the `tenantId` field (same pattern as
// `alert_deliveries`).
//
// Query discipline: Firestore composite indexes are only declared for
// collections that already need them (see firestore.indexes.json), so this
// repository deliberately uses SINGLE-field equality queries only and does
// the remaining filter/sort in memory. A compound where() here would fail
// in production with FAILED_PRECONDITION until an index is deployed.

import { BaseRepository } from "./base.repository";
import type { ReportRunDocument } from "@/documents/ReportRunDocument";

const MAX_LIST_SCAN = 200;

export class ReportRunRepository extends BaseRepository<ReportRunDocument> {
  constructor() {
    super("report_runs");
  }

  async record(entry: {
    tenantId: string;
    definitionId?: string | null;
    definitionName: string;
    type: string;
    status: ReportRunDocument["status"];
    rowCount: number;
    dedupeKey?: string | null;
    recipients?: string[];
    emailed?: number;
    failed?: number;
    error?: string | null;
    triggeredBy: ReportRunDocument["triggeredBy"];
  }): Promise<string> {
    const doc: ReportRunDocument = {
      ...entry,
      definitionId: entry.definitionId ?? null,
      dedupeKey: entry.dedupeKey ?? null,
      recipients: entry.recipients ?? [],
      emailed: entry.emailed ?? 0,
      failed: entry.failed ?? 0,
      error: entry.error ?? null,
    };
    return this.create(doc, entry.tenantId);
  }

  /** A `completed` run for this dedupeKey, if one exists (single-field query). */
  async findCompletedByDedupeKey(
    dedupeKey: string
  ): Promise<(ReportRunDocument & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("dedupeKey", "==", dedupeKey)
      .limit(10)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as ReportRunDocument) }));
    return rows.find((r) => r.status === "completed") ?? null;
  }

  /** Most recent runs for a tenant, newest first (sorted in memory). */
  async listByTenant(tenantId: string, limit = 100): Promise<(ReportRunDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as ReportRunDocument) }));
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows.slice(0, limit);
  }
}

export const reportRunRepository = new ReportRunRepository();
