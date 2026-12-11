import { adminDb } from "@/lib/firebase-admin";
import type {
  DashboardRawCollections,
  DashboardRawDoc,
  IDashboardDataRepository,
} from "@/interfaces/IDashboardDataRepository";

// "leave_requests" feeds the Dashboard On Leave count (item 4, 11 Dec
// 2026): it must derive from approved leave records covering today —
// the same source Staff Attendance reads — not the staff `status`
// field, which approving a leave never sets.
const COLLECTIONS = ["students", "staff", "fees", "attendance", "leave_requests"] as const;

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
    const [students, staff, fees, attendance, leaves] = await Promise.all(
      COLLECTIONS.map((collection) => this.listCollection(collection, tenantId))
    );
    return { students, staff, fees, attendance, leaves };
  }
}
