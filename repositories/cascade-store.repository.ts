// repositories/cascade-store.repository.ts
import { adminDb } from "@/lib/firebase-admin";
import type { CascadeStore, CascadeDoc } from "@/lib/deletion/cascade";

/**
 * T11: the Firestore-backed CascadeStore. This is the ONLY place that
 * adapts the cascade helpers (lib/deletion/cascade.ts) to Firestore:
 * services pass this store to cascadeDeleteStudent/cascadeDeleteStaff
 * instead of a db handle, so neither the services nor the cascade
 * module itself touches adminDb.
 */
export class FirestoreCascadeStore implements CascadeStore {
  async listByTenant(collection: string, tenantId: string): Promise<CascadeDoc[]> {
    const snapshot = await adminDb
      .collection(collection)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map((doc) => ({
      id: doc.id,
      data: (doc.data() as Record<string, any>) || {},
    }));
  }

  async deleteDoc(collection: string, id: string): Promise<void> {
    await adminDb.collection(collection).doc(id).delete();
  }

  async updateDoc(collection: string, id: string, data: Record<string, unknown>): Promise<void> {
    await adminDb.collection(collection).doc(id).update(data as Record<string, any>);
  }
}

export const cascadeStore = new FirestoreCascadeStore();
