// T11: ParentAlertService notifies in-app through
// ITenantUserNotificationRepository, never via adminDb.
import { ParentAlertService } from "@/services/parent-alert.service";
import type { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";
import type { ParentsRepository } from "@/repositories/parents.repository";
import type { StudentRepository } from "@/repositories/student.repository";
import type { ITenantUserNotificationRepository } from "@/interfaces/ITenantUserNotificationRepository";

function buildService(overrides: {
  parent?: Record<string, unknown> | null;
  student?: Record<string, unknown> | null;
} = {}) {
  const notifyUser = jest.fn().mockResolvedValue(undefined);
  const notificationsRepo = { notifyUser } as unknown as ITenantUserNotificationRepository;
  const deliveryRepo = {
    findSentByDedupeKey: jest.fn().mockResolvedValue(null),
    record: jest.fn().mockResolvedValue(undefined),
  } as unknown as AlertDeliveryRepository;
  const parentsRepo = {
    findById: jest.fn().mockResolvedValue(
      overrides.parent ?? { userId: "auth-1", email: "parent@example.com" }
    ),
  } as unknown as ParentsRepository;
  const studentRepo = {
    findById: jest.fn().mockResolvedValue(
      overrides.student ?? { primaryParentId: "parent-1", fullName: "Test Child" }
    ),
  } as unknown as StudentRepository;
  const sender = jest.fn().mockResolvedValue({ success: true, id: "msg-1" });
  const service = new ParentAlertService(
    deliveryRepo,
    parentsRepo,
    studentRepo,
    sender as never,
    notificationsRepo
  );
  return { service, notifyUser, sender };
}

const INPUT = {
  tenantId: "tenant-1",
  studentId: "student-1",
  studentName: "Test Child",
  type: "absence" as const,
  subject: "Absence alert",
  html: "<p>absent</p>",
};

describe("T11: ParentAlertService in-app notification via repository", () => {
  it("sends the email and mirrors the absence alert in-app", async () => {
    const { service, notifyUser } = buildService();

    const result = await service.sendAlert(INPUT);

    expect(result.status).toBe("sent");
    expect(notifyUser).toHaveBeenCalledWith(
      "tenant-1",
      "auth-1",
      expect.objectContaining({
        title: "Absence Alert",
        message: "Test Child was marked absent today.",
        type: "info",
        isRead: false,
        link: "/parent/attendance",
      })
    );
  });

  it("still notifies in-app when there is no parent email on file", async () => {
    const { service, notifyUser } = buildService({
      parent: { userId: "auth-1" },
      student: { primaryParentId: "parent-1" },
    });

    const result = await service.sendAlert(INPUT);

    expect(result.status).toBe("no-email");
    expect(notifyUser).toHaveBeenCalledWith(
      "tenant-1",
      "auth-1",
      expect.objectContaining({ title: "Absence Alert" })
    );
  });
});
