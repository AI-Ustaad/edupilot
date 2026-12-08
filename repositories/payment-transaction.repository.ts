// repositories/payment-transaction.repository.ts
// Payment transactions (feature #3). Top-level collection
// `payment_transactions`, tenant-scoped by the `tenantId` field.
// Single-field equality queries only, remaining filter/sort in memory
// (same discipline as alert-delivery.repository.ts — no composite
// indexes are declared for this collection).
import { BaseRepository } from "./base.repository";
import type { PaymentTransactionDocument } from "@/documents/PaymentTransactionDocument";

const MAX_LIST_SCAN = 200;

export class PaymentTransactionRepository extends BaseRepository<PaymentTransactionDocument> {
  constructor() {
    super("payment_transactions");
  }

  async createTransaction(
    data: Omit<PaymentTransactionDocument, "id" | "createdAt" | "updatedAt">,
    tenantId: string
  ): Promise<string> {
    return this.create(data, tenantId);
  }

  /** Find by the reference we sent to the gateway (callback lookup). */
  async findByGatewayRef(
    gatewayTxnRefNo: string
  ): Promise<(PaymentTransactionDocument & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("gatewayTxnRefNo", "==", gatewayTxnRefNo)
      .limit(5)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as PaymentTransactionDocument) }));
    return rows[0] ?? null;
  }

  async listByTenant(
    tenantId: string,
    limit = 100
  ): Promise<(PaymentTransactionDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as PaymentTransactionDocument) }));
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows.slice(0, limit);
  }

  async listByStudent(
    tenantId: string,
    studentId: string,
    limit = 100
  ): Promise<(PaymentTransactionDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .limit(MAX_LIST_SCAN)
      .get();
    const rows = snapshot.docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as PaymentTransactionDocument) }))
      .filter((r) => r.studentId === studentId);
    rows.sort((a, b) => {
      const ta = new Date((a as any).createdAt ?? 0).getTime();
      const tb = new Date((b as any).createdAt ?? 0).getTime();
      return tb - ta;
    });
    return rows.slice(0, limit);
  }
}
