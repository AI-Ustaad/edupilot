// interfaces/ITenantUserNotificationRepository.ts
// T11: in-app notifications for tenant users live here, not in
// ParentAlertService. Users are stored under `tenants/{tenantId}/users`
// and each notification is added to the user's `notifications` subcollection.
export interface TenantUserNotification {
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  link: string;
  createdAt: string;
}

export interface ITenantUserNotificationRepository {
  notifyUser(
    tenantId: string,
    authUid: string,
    notification: TenantUserNotification
  ): Promise<void>;
}
