import { adminDb } from "@/lib/firebase-admin";
import type {
  DashboardRawCollections,
  DashboardRawDoc,
  IDashboardDataRepository,
} from "@/interfaces/IDashboardDataRepository";

const COLLECTIONS = ["students", "staff", "fees", "attendance"] as const;

export class DashboardDataRepository implements IDashboardDataRepository {
  private async listCollection(
    collection: string,
    tenantId: string
  ): Promise<DashboardRawDoc[]> {
    try {
      const snap = await adminDb
        .collection(collection)
        .where("tenantId", "==", tenantId)
        .get();
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as DashboardRawDoc));
    } catch {
      return [];
    }
  }

  async getRawCollections(tenantId: string): Promise<DashboardRawCollections> {
    const [students, staff, fees, attendance] = await Promise.all(
      COLLECTIONS.map((collection) => this.listCollection(collection, tenantId))
    );
    return { students, staff, fees, attendance };
  }
}
