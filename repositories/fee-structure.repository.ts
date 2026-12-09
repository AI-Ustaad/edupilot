import { BaseRepository } from "./base.repository";
import type { FeeStructureDocument } from "@/documents/FeeStructureDocument";
import type { IFeeStructureRepository } from "@/interfaces/IFeeStructureRepository";

export class FeeStructureRepository extends BaseRepository<FeeStructureDocument> implements IFeeStructureRepository {
  constructor() {
    super("fee_structures");
  }

  async getFeeStructures(tenantId: string) {
    const snapshot = await this.db.collection(this.collectionName).where("tenantId", "==", tenantId).where("deleted", "==", false).get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeStructureDocument & { id: string }));
  }

  /**
   * T11: ensure a default fee head exists (the cross-module sync in
   * ConfigurationService.saveAndPublishConfiguration used to query +
   * add it via adminDb). No-op when a head with that name exists.
   */
  async ensureFeeHead(tenantId: string, name: string, currency: string): Promise<void> {
    const existing = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("name", "==", name)
      .get();
    if (!existing.empty) return;
    await this.db.collection(this.collectionName).add({
      name,
      amount: 5000,
      currency: currency || "PKR",
      frequency: "monthly",
      tenantId,
      createdAt: new Date().toISOString(),
    });
  }

  async upsertFeeStructures(
    entries: Array<{ id: string; data: FeeStructureDocument }>
  ): Promise<void> {
    if (entries.length === 0) return;
    const batch = this.db.batch();
    for (const entry of entries) {
      // The caller owns the document shape (incl. tenantId); the
      // repository only owns the Firestore write, as before in the route.
      batch.set(this.db.collection(this.collectionName).doc(entry.id), entry.data, { merge: true });
    }
    await batch.commit();
  }
}
