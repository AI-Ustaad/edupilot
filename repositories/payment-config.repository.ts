// repositories/payment-config.repository.ts
// Per-tenant online-payment toggles (feature #3). One doc per tenant in
// the `payment_config` collection, doc id = tenantId. The doc holds ONLY
// booleans — gateway secrets live in env vars and are never stored here.
import { BaseRepository } from "./base.repository";
import {
  DEFAULT_PAYMENT_CONFIG,
  type PaymentConfigDocument,
} from "@/documents/PaymentTransactionDocument";

export class PaymentConfigRepository extends BaseRepository<PaymentConfigDocument> {
  constructor() {
    super("payment_config");
  }

  async get(tenantId: string): Promise<PaymentConfigDocument> {
    const doc = await this.db.collection(this.collectionName).doc(tenantId).get();
    const data = doc.exists ? (doc.data() as PaymentConfigDocument) : null;
    return {
      tenantId,
      id: tenantId,
      jazzcashEnabled: data?.jazzcashEnabled ?? DEFAULT_PAYMENT_CONFIG.jazzcashEnabled,
      easypaisaEnabled: data?.easypaisaEnabled ?? DEFAULT_PAYMENT_CONFIG.easypaisaEnabled,
      remindersEnabled: data?.remindersEnabled ?? DEFAULT_PAYMENT_CONFIG.remindersEnabled,
      updatedBy: data?.updatedBy ?? null,
      updatedAt: data?.updatedAt,
    };
  }

  async save(
    tenantId: string,
    patch: Partial<Pick<PaymentConfigDocument, "jazzcashEnabled" | "easypaisaEnabled" | "remindersEnabled">>,
    updatedBy?: string | null
  ): Promise<PaymentConfigDocument> {
    const payload = {
      ...patch,
      tenantId,
      updatedBy: updatedBy ?? null,
      updatedAt: new Date().toISOString(),
    };
    await this.db.collection(this.collectionName).doc(tenantId).set(payload, { merge: true });
    return this.get(tenantId);
  }
}
