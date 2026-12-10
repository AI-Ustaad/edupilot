// T11: TenantUserNotificationRepository owns the tenant-users notification write.
import { TenantUserNotificationRepository } from "@/repositories/tenant-user-notification.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("TenantUserNotificationRepository [T11]", () => {
  it("adds the notification to the matched tenant user's subcollection", async () => {
    const adminDb = require("@/lib/firebase-admin").adminDb;
    const mockAdd = jest.fn().mockResolvedValue({ id: "notif-1" });
    const mockGet = jest.fn().mockResolvedValue({
      docs: [{ ref: { collection: jest.fn(() => ({ add: mockAdd })) } }],
    });
    const usersCollection = {
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      get: mockGet,
    };
    const tenantDoc = { collection: jest.fn(() => usersCollection) };
    (adminDb.collection as jest.Mock).mockReturnValue({ doc: jest.fn(() => tenantDoc) });

    await new TenantUserNotificationRepository().notifyUser("tenant-1", "auth-1", {
      title: "Absence Alert",
      message: "Test Child was marked absent today.",
      type: "info",
      isRead: false,
      link: "/parent/attendance",
      createdAt: "2026-12-09T00:00:00.000Z",
    });

    expect(adminDb.collection).toHaveBeenCalledWith("tenants");
    expect(tenantDoc.collection).toHaveBeenCalledWith("users");
    expect(usersCollection.where).toHaveBeenCalledWith("uid", "==", "auth-1");
    expect(usersCollection.limit).toHaveBeenCalledWith(1);
    expect(mockAdd).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Absence Alert", link: "/parent/attendance" })
    );
  });

  it("does nothing when no tenant user matches", async () => {
    const adminDb = require("@/lib/firebase-admin").adminDb;
    const mockAdd = jest.fn();
    const mockGet = jest.fn().mockResolvedValue({ docs: [] });
    const usersCollection = {
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      get: mockGet,
    };
    const tenantDoc = { collection: jest.fn(() => usersCollection) };
    (adminDb.collection as jest.Mock).mockReturnValue({ doc: jest.fn(() => tenantDoc) });

    await new TenantUserNotificationRepository().notifyUser("tenant-1", "nobody", {
      title: "x",
      message: "y",
      type: "info",
      isRead: false,
      link: "/parent/attendance",
      createdAt: "2026-12-09T00:00:00.000Z",
    });

    expect(mockAdd).not.toHaveBeenCalled();
  });
});
