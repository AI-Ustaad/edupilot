// repositories/alert-delivery.repository.ts
// Delivery log for parent email alerts (feature #2). Top-level collection
// `alert_deliveries`, tenant-scoped by the `tenantId` field (same pattern as
// the `parents` collection).
//
// Query discipline: Firestore composite indexes are only declared for
// collections that already need them (see firestore.indexes.json), so this
// repository deliberately uses SINGLE-field equality queries only and does
// the remaining filter/sort in memory. A compound where() here would fail
// in production with FAILED_PRECONDITION until an index is deployed.

import { BaseRepository } from "./base.repository";
import type { AlertDeliveryDocument, ParentAlertType, AlertDeliveryStatus } from "@/documents/AlertDeliveryDocument";

const MAX_LIST_SCAN = 200;

export class AlertDeliveryRepository extends BaseRepository<AlertDeliveryDocument> {
  constructor() {
    super("alert_deliveries");
  }

  // NOTE: written out instead of Omit<AlertDeliveryDocument, ...> — Omit
  // over a document with a `[key: string]: any` index signature drops the
  // named properties from the resulting type.
  async record(entry: {
    tenantId: string;
    parentId?: string | null;
    parentEmail?: string | null;
    studentId?: string | null;
    studentName?: string;
    type: ParentAlertType;
    status: AlertDeliveryStatus;
    providerMessageId?: string | null;
    error?: string | null;
    subject?: string;
    dedupeKey?: string | null;
  }): Promise<string> {
    const doc: AlertDeliveryDocument = {
      ...entry,
      channel: "email",
    };
    return this.create(doc, entry.tenantId);
  }

  /** A `sent` row for this dedupeKey, if one exists (single-field query). */
  async findSentByDedupeKey(dedupeKey: string): Promise<(AlertDeliveryDocument & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("dedupeKey", "==", dedupeKey)
      .limit(10)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as AlertDeliveryDocument) }));
    return rows.find((r) => r.status === "sent") ?? null;
  }

  /** Most recent deliveries for a tenant, newest first (sorted in memory). */
  async listByTenant(tenantId: string, limit = 100): Promise<(AlertDeliveryDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as AlertDeliveryDocument) }));
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows.slice(0, limit);
  }
}

export const alertDeliveryRepository = new AlertDeliveryRepository();
