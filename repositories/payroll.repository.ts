import { BaseRepository } from "./base.repository";
import type {
  IPayrollRepository,
  PayrollEntry,
} from "@/interfaces/IPayrollRepository";

export class PayrollRepository
  extends BaseRepository<PayrollEntry>
  implements IPayrollRepository
{
  constructor() {
    super("payroll");
  }

  async findByTenantAndMonth(tenantId: string, month: string): Promise<PayrollEntry[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("month", "==", month)
      .get();
    return snapshot.docs.map(
      (doc) => ({ id: doc.id, ...doc.data() } as PayrollEntry)
    );
  }

  async findById(docId: string): Promise<PayrollEntry | null> {
    const snap = await this.db.collection(this.collectionName).doc(docId).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...snap.data() } as PayrollEntry;
  }

  async save(docId: string, data: Record<string, unknown>): Promise<void> {
    await this.db.collection(this.collectionName).doc(docId).set(data, { merge: true });
  }

  async saveBatch(
    entries: Array<{ id: string; data: Record<string, unknown> }>
  ): Promise<void> {
    if (entries.length === 0) return;
    const batch = this.db.batch();
    for (const entry of entries) {
      batch.set(this.db.collection(this.collectionName).doc(entry.id), entry.data, {
        merge: true,
      });
    }
    await batch.commit();
  }
}
