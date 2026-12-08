import { ParentAlertService } from "@/services/parent-alert.service";

jest.mock("@/lib/email", () => ({
  sendEmail: jest.fn(),
}));

import { sendEmail } from "@/lib/email";

const mockSendEmail = sendEmail as jest.Mock;

describe("ParentAlertService (feature #2: parent email alerts)", () => {
  let mockDeliveryRepo: any;
  let mockParentsRepo: any;
  let mockStudentRepo: any;
  let service: ParentAlertService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDeliveryRepo = {
      record: jest.fn().mockResolvedValue("log-1"),
      findSentByDedupeKey: jest.fn().mockResolvedValue(null),
      listByTenant: jest.fn().mockResolvedValue([]),
    };
    mockParentsRepo = { findById: jest.fn().mockResolvedValue(null) };
    mockStudentRepo = { findById: jest.fn().mockResolvedValue(null) };
    mockSendEmail.mockResolvedValue({ success: true, id: "msg-123" });
    service = new ParentAlertService(mockDeliveryRepo, mockParentsRepo, mockStudentRepo, mockSendEmail as any);
  });

  describe("resolveRecipient", () => {
    it("prefers the portal parent doc email via primaryParentId", async () => {
      mockParentsRepo.findById.mockResolvedValue({ id: "p-1", email: "portal@example.com", userId: "p-1" });
      const r = await service.resolveRecipient(
        { id: "s-1", primaryParentId: "p-1", guardianEmail: "guardian@example.com" },
        "tenant-1"
      );
      expect(r).toEqual({ email: "portal@example.com", parentId: "p-1", authUid: "p-1", source: "parent-doc" });
    });

    it("falls back to the student guardianEmail when the parent doc has no email", async () => {
      mockParentsRepo.findById.mockResolvedValue({ id: "p-1", email: undefined, userId: "p-1" });
      const r = await service.resolveRecipient(
        { id: "s-1", primaryParentId: "p-1", guardianEmail: "guardian@example.com" },
        "tenant-1"
      );
      expect(r.email).toBe("guardian@example.com");
      expect(r.source).toBe("student");
      expect(r.authUid).toBe("p-1");
    });

    it("falls back to the student email field when there is no parent link", async () => {
      const r = await service.resolveRecipient({ id: "s-1", email: "student@example.com" }, "tenant-1");
      expect(r.email).toBe("student@example.com");
      expect(r.source).toBe("student");
    });

    it("returns no email when nothing is on file", async () => {
      const r = await service.resolveRecipient({ id: "s-1", fullName: "No Email" }, "tenant-1");
      expect(r).toEqual({ email: null, parentId: null, authUid: null, source: "none" });
    });
  });

  describe("sendAlert", () => {
    const base = {
      tenantId: "tenant-1",
      studentId: "s-1",
      studentName: "Ali Ahmed",
      type: "absence" as const,
      subject: "Absence Alert",
      html: "<p>absent</p>",
      dedupeKey: "tenant-1:absence:s-1:2026-12-07",
      recipient: { email: "parent@example.com", parentId: "p-1", authUid: "p-1", source: "parent-doc" as const },
    };

    it("sends the email and logs sent with the provider message id", async () => {
      const result = await service.sendAlert(base);
      expect(result).toMatchObject({ status: "sent", sent: true, providerMessageId: "msg-123", email: "parent@example.com" });
      expect(mockSendEmail).toHaveBeenCalledWith("parent@example.com", "Absence Alert", "<p>absent</p>");
      expect(mockDeliveryRepo.record).toHaveBeenCalledWith(
        expect.objectContaining({ status: "sent", providerMessageId: "msg-123", dedupeKey: base.dedupeKey })
      );
    });

    it("logs failed with the error and never throws when the provider fails", async () => {
      mockSendEmail.mockResolvedValue({ success: false, error: { message: "bad key" } });
      const result = await service.sendAlert(base);
      expect(result.status).toBe("failed");
      expect(result.sent).toBe(false);
      expect(result.error).toContain("bad key");
      expect(mockDeliveryRepo.record).toHaveBeenCalledWith(
        expect.objectContaining({ status: "failed", parentEmail: "parent@example.com" })
      );
    });

    it("logs no-email and does not send when no address is on file", async () => {
      const result = await service.sendAlert({
        ...base,
        recipient: { email: null, parentId: "p-1", authUid: "p-1", source: "none" as const },
      });
      expect(result).toMatchObject({ status: "no-email", sent: false, email: null });
      expect(mockSendEmail).not.toHaveBeenCalled();
      expect(mockDeliveryRepo.record).toHaveBeenCalledWith(
        expect.objectContaining({ status: "no-email", parentEmail: null })
      );
    });

    it("does not re-send when a sent row already covers the dedupe key", async () => {
      mockDeliveryRepo.findSentByDedupeKey.mockResolvedValue({ id: "log-0", status: "sent", providerMessageId: "msg-0" });
      const result = await service.sendAlert(base);
      expect(result.duplicate).toBe(true);
      expect(result.sent).toBe(false);
      expect(mockSendEmail).not.toHaveBeenCalled();
      expect(mockDeliveryRepo.record).not.toHaveBeenCalled();
    });
  });

  describe("sendTestAlert", () => {
    it("sends only to the typed address and logs it as a test", async () => {
      const result = await service.sendTestAlert("tenant-1", " admin@example.com ");
      expect(result).toMatchObject({ status: "sent", sent: true, email: "admin@example.com" });
      expect(mockSendEmail).toHaveBeenCalledWith("admin@example.com", "EduPilot Test Alert", expect.stringContaining("test alert"));
      expect(mockDeliveryRepo.record).toHaveBeenCalledWith(
        expect.objectContaining({ type: "test", parentEmail: "admin@example.com", studentId: null })
      );
    });

    it("rejects an invalid test address without sending", async () => {
      await expect(service.sendTestAlert("tenant-1", "not-an-email")).rejects.toThrow("valid test email");
      expect(mockSendEmail).not.toHaveBeenCalled();
    });
  });
});
