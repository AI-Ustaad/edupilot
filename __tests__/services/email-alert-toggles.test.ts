// Per-type email-alert toggles (Top 10 #2): toggles persist in tenant
// settings (settings/general.emailAlertToggles) and are honored by
// ParentAlertService.sendAlert — a disabled type sends no email and is
// logged as `disabled`, never `sent`. WhatsApp/SMS are deferred; the
// admin test alert is not toggleable.
import {
  ParentAlertService,
  normalizeEmailAlertToggles,
  EMAIL_ALERT_TYPES,
} from "@/services/parent-alert.service";

jest.mock("@/lib/email", () => ({
  sendEmail: jest.fn(),
}));

import { sendEmail } from "@/lib/email";

const mockSendEmail = sendEmail as jest.Mock;

const ALL_ON = { absence: true, "fee-due": true, results: true, "payment-receipt": true };

function buildService(storedGeneral: Record<string, any> | null = null) {
  const deliveryRepo: any = {
    record: jest.fn().mockResolvedValue("log-1"),
    findSentByDedupeKey: jest.fn().mockResolvedValue(null),
    listByTenant: jest.fn().mockResolvedValue([]),
  };
  const parentsRepo: any = { findById: jest.fn().mockResolvedValue(null) };
  const studentRepo: any = { findById: jest.fn().mockResolvedValue(null) };
  const notificationsRepo: any = { notifyUser: jest.fn().mockResolvedValue(undefined) };
  const settingsRepo: any = {
    getGeneral: jest.fn().mockResolvedValue(storedGeneral),
    updateGeneral: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ParentAlertService(
    deliveryRepo,
    parentsRepo,
    studentRepo,
    mockSendEmail as any,
    notificationsRepo,
    settingsRepo
  );
  return { service, deliveryRepo, notificationsRepo, settingsRepo };
}

const baseInput = {
  tenantId: "tenant-1",
  studentId: "s-1",
  studentName: "Test Child",
  subject: "Alert",
  html: "<p>alert</p>",
  recipient: { email: "parent@example.com", parentId: "p-1", authUid: "p-1", source: "parent-doc" as const },
};

describe("normalizeEmailAlertToggles", () => {
  it("defaults every type to enabled when nothing is stored", () => {
    expect(normalizeEmailAlertToggles(undefined)).toEqual(ALL_ON);
    expect(normalizeEmailAlertToggles(null)).toEqual(ALL_ON);
    expect(normalizeEmailAlertToggles("junk")).toEqual(ALL_ON);
  });

  it("only an explicit false disables a type", () => {
    expect(normalizeEmailAlertToggles({ absence: false, results: "no", "fee-due": 0 })).toEqual({
      ...ALL_ON,
      absence: false,
    });
  });
});

describe("getEmailAlertToggles / updateEmailAlertToggles (tenant settings)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns all-enabled defaults for a tenant with no settings, without writing", async () => {
    const { service, settingsRepo } = buildService(null);
    await expect(service.getEmailAlertToggles("tenant-1")).resolves.toEqual(ALL_ON);
    expect(settingsRepo.getGeneral).toHaveBeenCalledWith("tenant-1");
    expect(settingsRepo.updateGeneral).not.toHaveBeenCalled();
  });

  it("reads stored toggles from settings/general", async () => {
    const { service } = buildService({ emailAlertToggles: { "fee-due": false } });
    await expect(service.getEmailAlertToggles("tenant-1")).resolves.toEqual({
      ...ALL_ON,
      "fee-due": false,
    });
  });

  it("persists a partial update as the full merged toggle map", async () => {
    const { service, settingsRepo } = buildService({ emailAlertToggles: { absence: false } });
    const next = await service.updateEmailAlertToggles("tenant-1", { results: false });
    expect(next).toEqual({ ...ALL_ON, absence: false, results: false });
    expect(settingsRepo.updateGeneral).toHaveBeenCalledWith("tenant-1", {
      emailAlertToggles: { ...ALL_ON, absence: false, results: false },
    });
  });

  it("re-enabling a type persists true again", async () => {
    const { service, settingsRepo } = buildService({ emailAlertToggles: { absence: false } });
    await service.updateEmailAlertToggles("tenant-1", { absence: true });
    expect(settingsRepo.updateGeneral).toHaveBeenCalledWith("tenant-1", {
      emailAlertToggles: ALL_ON,
    });
  });

  it("rejects an empty/unknown-only update without writing", async () => {
    const { service, settingsRepo } = buildService(null);
    await expect(service.updateEmailAlertToggles("tenant-1", {})).rejects.toThrow(
      "At least one email alert toggle"
    );
    await expect(
      service.updateEmailAlertToggles("tenant-1", { whatsapp: false } as any)
    ).rejects.toThrow("At least one email alert toggle");
    expect(settingsRepo.updateGeneral).not.toHaveBeenCalled();
  });

  it("does not overwrite stored toggles when the settings read fails during update", async () => {
    const { service, settingsRepo } = buildService(null);
    settingsRepo.getGeneral.mockRejectedValue(new Error("firestore down"));
    await expect(service.updateEmailAlertToggles("tenant-1", { absence: false })).rejects.toThrow(
      "firestore down"
    );
    expect(settingsRepo.updateGeneral).not.toHaveBeenCalled();
  });
});

describe("sendAlert honors per-type toggles", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true, id: "msg-123" });
  });

  it.each(EMAIL_ALERT_TYPES)("disabled %s: no email sent, logged disabled (never sent)", async (type) => {
    const { service, deliveryRepo, notificationsRepo } = buildService({
      emailAlertToggles: { [type]: false },
    });
    const result = await service.sendAlert({ ...baseInput, type, dedupeKey: `tenant-1:${type}:s-1` });

    expect(result).toMatchObject({ status: "disabled", sent: false, disabled: true, email: "parent@example.com" });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(deliveryRepo.record).toHaveBeenCalledTimes(1);
    expect(deliveryRepo.record).toHaveBeenCalledWith(
      expect.objectContaining({ type, status: "disabled", parentEmail: "parent@example.com" })
    );
    expect(deliveryRepo.record).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "sent" })
    );
    // Email toggle only: the in-app portal notification still fires.
    expect(notificationsRepo.notifyUser).toHaveBeenCalled();
  });

  it("an enabled type still sends while another type is disabled", async () => {
    const { service, deliveryRepo } = buildService({ emailAlertToggles: { absence: false } });
    const result = await service.sendAlert({ ...baseInput, type: "results" });
    expect(result).toMatchObject({ status: "sent", sent: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(deliveryRepo.record).toHaveBeenCalledWith(expect.objectContaining({ status: "sent" }));
  });

  it("sends as before when no toggles are stored (back-compat)", async () => {
    const { service } = buildService(null);
    const result = await service.sendAlert({ ...baseInput, type: "absence" });
    expect(result).toMatchObject({ status: "sent", sent: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("fails open (sends) when the toggle read errors, like the dedupe lookup", async () => {
    const { service, settingsRepo } = buildService(null);
    settingsRepo.getGeneral.mockRejectedValue(new Error("firestore down"));
    const result = await service.sendAlert({ ...baseInput, type: "absence" });
    expect(result).toMatchObject({ status: "sent", sent: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("the admin test alert is not toggleable: it sends even with every type off", async () => {
    const { service, deliveryRepo } = buildService({
      emailAlertToggles: { absence: false, "fee-due": false, results: false, "payment-receipt": false },
    });
    const result = await service.sendTestAlert("tenant-1", "admin@example.com");
    expect(result).toMatchObject({ status: "sent", sent: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(deliveryRepo.record).toHaveBeenCalledWith(
      expect.objectContaining({ type: "test", status: "sent" })
    );
  });
});
