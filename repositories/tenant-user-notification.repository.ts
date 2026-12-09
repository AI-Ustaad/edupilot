import { adminDb } from "@/lib/firebase-admin";
import type {
  ITenantUserNotificationRepository,
  TenantUserNotification,
} from "@/interfaces/ITenantUserNotificationRepository";

export class TenantUserNotificationRepository
  implements ITenantUserNotificationRepository
{
  async notifyUser(
    tenantId: string,
    authUid: string,
    notification: TenantUserNotification
  ): Promise<void> {
    const userSnap = await adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("users")
      .where("uid", "==", authUid)
      .limit(1)
      .get();
    for (const userDoc of userSnap.docs) {
      await userDoc.ref.collection("notifications").add(notification);
    }
  }
}
