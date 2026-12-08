// documents/ReportRunDocument.ts
// One row per report execution — manual or scheduled (Top 10 #10). The run
// log is the audit trail for scheduled delivery: what ran, when, how many
// rows it produced, who it was emailed to, and whether it failed. It is
// also the dedupe store for the daily cron: a `completed` run for a
// definition + date blocks a second send the same day.
//
// Top-level collection `report_runs`, tenant-scoped by the `tenantId` field
// (same pattern as the `parents` and `alert_deliveries` collections).
//
// Query discipline: single-field equality queries only, remaining
// filter/sort in memory — no composite indexes (see firestore.indexes.json).

export type ReportRunStatus = "completed" | "failed" | "partial";

export type ReportRunTrigger = "schedule" | "manual" | "cron";

export interface ReportRunDocument {
  id?: string;
  tenantId: string;
  definitionId?: string | null;
  definitionName: string;
  type: string;
  status: ReportRunStatus;
  rowCount: number;
  /** `${definitionId}:${yyyy-mm-dd}` for scheduled runs; null for manual runs. */
  dedupeKey?: string | null;
  recipients?: string[];
  emailed?: number;
  failed?: number;
  error?: string | null;
  triggeredBy: ReportRunTrigger;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}
