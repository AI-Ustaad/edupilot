import { adminDb } from "@/lib/firebase-admin";
import type {
  IMaintenanceRepository,
  MaintenanceDoc,
} from "@/interfaces/IMaintenanceRepository";

/**
 * T11: Firestore access for the admin maintenance cleanup tool
 * (app/api/v1/admin/clean-stuck-data). The tool spans 12 collections, so
 * this repository is deliberately collection-parameterised instead of one
 * repository per collection. Reads return [] on error, matching the old
 * `.catch(() => ({ docs: [] }))` behaviour of the route.
 */
export class MaintenanceRepository implements IMaintenanceRepository {
  async listByTenant(collection: string, tenantId: string): Promise<MaintenanceDoc[]> {
    try {
      const snap = await adminDb
        .collection(collection)
        .where("tenantId", "==", tenantId)
        .get();
      return snap.docs.map((doc) => ({
        id: doc.id,
        data: () => (doc.data() || {}) as Record<string, unknown>,
      }));
    } catch {
      return [];
    }
  }

  async deleteDoc(collection: string, id: string): Promise<void> {
    await adminDb.collection(collection).doc(id).delete();
  }

  async findUsersByEmail(email: string): Promise<MaintenanceDoc[]> {
    try {
      const snap = await adminDb.collection("users").where("email", "==", email).get();
      return snap.docs.map((doc) => ({
        id: doc.id,
        data: () => (doc.data() || {}) as Record<string, unknown>,
      }));
    } catch {
      return [];
    }
  }
}
