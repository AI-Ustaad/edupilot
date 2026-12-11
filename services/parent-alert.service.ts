// services/parent-alert.service.ts
// Parent email alerts (feature #2): absence, fee-due and results alerts sent
// to a parent's email, plus an admin test action. Email is ADDITIVE — the
// existing in-app notification behaviour is kept; a parent with a portal
// account also gets the alert in-app, so a parent without an email address
// still sees it in the portal.
//
// Delivery rules:
// - Recipient resolution: portal parent doc first (student.primaryParentId /
//   student.parentId -> parents collection), then the student record's
//   guardianEmail / parentEmail / email. A parent with no email anywhere is
//   logged as `no-email`, never emailed, never crashed on.
// - Dedupe: a `sent` delivery-log row for the same dedupeKey blocks a
//   re-send (a daily cron or a re-mark must not spam the parent).
// - Every attempt is written to the `alert_deliveries` log with status
//   sent / failed / no-email and the provider message id or error. Email
//   failures are recorded, never silently swallowed. A delivery-log write
//   that itself fails is logged loudly but must not fail the alert.
// - Test alerts go ONLY to the address the admin typed. No recipient
//   resolution, no dedupe, no in-app notification, never to real parents.
// - Per-type email toggles (Top 10 #2): the tenant can switch email off per
//   alert type (absence / fee-due / results / payment-receipt) in
//   tenants/{tenantId}/settings/general.emailAlertToggles. A disabled type
//   sends no email and is logged as `disabled` (never `sent`); the in-app
//   portal notification still fires — the toggle governs email only. The
//   admin test alert is not toggleable, so delivery can always be verified.
//   Missing settings mean every type is enabled (pre-toggle behaviour).
//   WhatsApp/SMS are deferred (paid, after sales) — no senders here.

import { sendEmail } from "@/lib/email";
import { logger } from "@/lib/logger/logger";
import { ParentsRepository } from "@/repositories/parents.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";
import { SettingsRepository } from "@/repositories/settings.repository";
import { TenantUserNotificationRepository } from "@/repositories/tenant-user-notification.repository";
import type { ITenantUserNotificationRepository } from "@/interfaces/ITenantUserNotificationRepository";
import type { ISettingsRepository } from "@/interfaces/ISettingsRepository";
import type { AlertDeliveryStatus, ParentAlertType } from "@/documents/AlertDeliveryDocument";

/** Alert types whose email can be toggled per tenant (every type except the admin test). */
export const EMAIL_ALERT_TYPES = ["absence", "fee-due", "results", "payment-receipt"] as const;
export type EmailAlertType = (typeof EMAIL_ALERT_TYPES)[number];
export type EmailAlertToggles = Record<EmailAlertType, boolean>;

export const DEFAULT_EMAIL_ALERT_TOGGLES: EmailAlertToggles = {
  absence: true,
  "fee-due": true,
  results: true,
  "payment-receipt": true,
};

/** Only an explicit `false` disables a type; anything else keeps the default (enabled). */
export function normalizeEmailAlertToggles(raw: unknown): EmailAlertToggles {
  const stored = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const toggles = { ...DEFAULT_EMAIL_ALERT_TOGGLES };
  for (const type of EMAIL_ALERT_TYPES) {
    if (stored[type] === false) toggles[type] = false;
  }
  return toggles;
}

export interface ParentRecipient {
  email: string | null;
  parentId: string | null;
  authUid: string | null;
  source: "parent-doc" | "student" | "none";
}

export interface ParentAlertInput {
  tenantId: string;
  studentId?: string | null;
  studentName?: string;
  type: ParentAlertType;
  subject: string;
  html: string;
  /** Dedupe key, e.g. `absence:<studentId>:<date>`. No key = no dedupe. */
  dedupeKey?: string | null;
  /** Pre-resolved recipient; resolved from the student record when omitted. */
  recipient?: ParentRecipient;
}

export interface ParentAlertResult {
  status: AlertDeliveryStatus;
  sent: boolean;
  /** True when an earlier `sent` row already covered this dedupeKey. */
  duplicate?: boolean;
  /** True when the tenant's email toggle for this type is off (nothing sent). */
  disabled?: boolean;
  providerMessageId?: string | null;
  error?: string | null;
  email?: string | null;
}

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function absenceEmailBody(studentName: string, date: string, classLabel: string): { subject: string; html: string } {
  return {
    subject: `Absence Alert — ${studentName} (${date})`,
    html: `<p>Dear Parent,</p><p>Your child <strong>${studentName}</strong>${classLabel ? ` (Class ${classLabel})` : ""} was marked <strong>absent</strong> on <strong>${date}</strong>.</p><p>Please contact the school if this is unexpected.</p><p><a href="${BASE_URL}/parent/dashboard">View in Parent Portal</a></p>`,
  };
}

export function feeDueEmailBody(studentName: string, dueAmount: number, feeMonth: string, dueDate: string): { subject: string; html: string } {
  return {
    subject: "Fee Due Reminder",
    html: `<p>Dear Parent,</p><p>This is a reminder that <strong>Rs. ${dueAmount}</strong> for <strong>${feeMonth}</strong> for <strong>${studentName}</strong> was due on <strong>${dueDate}</strong>.</p><p>Please log in to the portal to make the payment.</p><a href="${BASE_URL}/parent/dashboard">Pay Now</a>`,
  };
}

export function resultsEmailBody(studentName: string, term: string): { subject: string; html: string } {
  return {
    subject: `Exam Results Published - ${term}`,
    html: `<p>Dear Parent,</p><p>Results for <strong>${studentName}</strong> in <strong>${term}</strong> are now available.</p><p><a href="${BASE_URL}/parent/results">View Results</a></p>`,
  };
}

export function testEmailBody(): { subject: string; html: string } {
  return {
    subject: "EduPilot Test Alert",
    html: `<p>This is a test alert from EduPilot. If you received this email, parent email alerts are working.</p><p>No real parent was notified by this test.</p>`,
  };
}

export function paymentReceiptEmailBody(
  studentName: string,
  amount: number,
  feeMonth: string,
  receiptNumber: string,
  gateway: string
): { subject: string; html: string } {
  const gatewayLabel = gateway === "jazzcash" ? "JazzCash" : "Easypaisa";
  return {
    subject: `Payment Received — Rs. ${amount} (${feeMonth})`,
    html: `<p>Dear Parent,</p><p>We received your online payment of <strong>Rs. ${amount}</strong> via <strong>${gatewayLabel}</strong> for <strong>${studentName}</strong> (${feeMonth}).</p><p>Receipt number: <strong>${receiptNumber}</strong></p><p><a href="${BASE_URL}/parent/fees">View receipt in Parent Portal</a></p>`,
  };
}

export function instalmentDueEmailBody(
  studentName: string,
  instalmentNumber: number,
  instalmentCount: number,
  amount: number,
  feeMonth: string,
  dueDate: string,
  overdue: boolean
): { subject: string; html: string } {
  return {
    subject: overdue
      ? `Instalment Overdue — Rs. ${amount} (${feeMonth})`
      : `Instalment Due Soon — Rs. ${amount} (${feeMonth})`,
    html: `<p>Dear Parent,</p><p>Instalment <strong>${instalmentNumber} of ${instalmentCount}</strong> of <strong>Rs. ${amount}</strong> for <strong>${studentName}</strong> (${feeMonth}) ${overdue ? `was due on <strong>${dueDate}</strong> and is now <strong>overdue</strong>` : `is due on <strong>${dueDate}</strong>`}.</p><p>Please log in to the portal to pay online (JazzCash / Easypaisa) or contact the school.</p><a href="${BASE_URL}/parent/fees">Pay Now</a>`,
  };
}

function stringifyError(error: unknown): string {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export class ParentAlertService {
  private deliveryRepo: AlertDeliveryRepository;
  private parentsRepo: ParentsRepository;
  private studentRepo: StudentRepository;
  private sender: typeof sendEmail;
  private notificationsRepo: ITenantUserNotificationRepository;
  private settingsRepo: Pick<ISettingsRepository, "getGeneral" | "updateGeneral">;

  constructor(
    deliveryRepo?: AlertDeliveryRepository,
    parentsRepo?: ParentsRepository,
    studentRepo?: StudentRepository,
    sender?: typeof sendEmail,
    // T11: in-app notifications go through this repository, not adminDb.
    notificationsRepo?: ITenantUserNotificationRepository,
    // Per-type email toggles live in tenant settings (settings/general).
    settingsRepo?: Pick<ISettingsRepository, "getGeneral" | "updateGeneral">
  ) {
    this.deliveryRepo = deliveryRepo ?? new AlertDeliveryRepository();
    this.parentsRepo = parentsRepo ?? new ParentsRepository();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.sender = sender ?? sendEmail;
    this.notificationsRepo = notificationsRepo ?? new TenantUserNotificationRepository();
    this.settingsRepo = settingsRepo ?? new SettingsRepository();
  }

  /**
   * The tenant's per-type email toggles. Read-only (never writes defaults).
   * A settings read failure falls back to all-enabled — the pre-toggle
   * behaviour — rather than silently suppressing every parent alert.
   */
  async getEmailAlertToggles(tenantId: string): Promise<EmailAlertToggles> {
    try {
      return await this.readEmailAlertToggles(tenantId);
    } catch (e) {
      logger.error("[ParentAlertService] email-alert toggle read failed; defaulting to enabled", {
        metadata: { error: e, tenantId },
      });
      return { ...DEFAULT_EMAIL_ALERT_TOGGLES };
    }
  }

  /**
   * Persist a partial toggle update (merge over the stored toggles, write
   * the full map back to settings/general). Unlike the read path this does
   * NOT fail open: if the current toggles cannot be read, the error
   * propagates instead of overwriting other types with defaults.
   */
  async updateEmailAlertToggles(
    tenantId: string,
    patch: Partial<EmailAlertToggles>
  ): Promise<EmailAlertToggles> {
    const clean: Partial<EmailAlertToggles> = {};
    for (const type of EMAIL_ALERT_TYPES) {
      if (typeof patch?.[type] === "boolean") clean[type] = patch[type];
    }
    if (Object.keys(clean).length === 0) {
      throw new Error("At least one email alert toggle is required");
    }
    const current = await this.readEmailAlertToggles(tenantId);
    const next: EmailAlertToggles = { ...current, ...clean };
    await this.settingsRepo.updateGeneral(tenantId, { emailAlertToggles: next });
    return next;
  }

  private async readEmailAlertToggles(tenantId: string): Promise<EmailAlertToggles> {
    const general = await this.settingsRepo.getGeneral(tenantId);
    return normalizeEmailAlertToggles(general?.emailAlertToggles);
  }

  /** Resolve the parent's email for a student: portal parent doc first, then the student record. */
  async resolveRecipient(student: any, tenantId: string): Promise<ParentRecipient> {
    const parentId: string | null = student?.primaryParentId || student?.parentId || null;
    let authUid: string | null = null;

    if (parentId) {
      try {
        const parent = await this.parentsRepo.findById(parentId, tenantId);
        if (parent) {
          authUid = parent?.userId || parentId;
          const parentEmail = parent?.email || parent?.personal?.email || null;
          if (parentEmail) {
            return { email: parentEmail, parentId, authUid, source: "parent-doc" };
          }
        }
      } catch (e) {
        logger.error(`[ParentAlertService] parent lookup failed for ${parentId}`, { metadata: { error: e } });
      }
    }

    const email =
      student?.guardianEmail || student?.parentEmail || student?.guardian_email || student?.email || null;
    return { email: email || null, parentId, authUid, source: email ? "student" : "none" };
  }

  async sendAlert(input: ParentAlertInput): Promise<ParentAlertResult> {
    const recipient: ParentRecipient =
      input.recipient ??
      (await this.resolveRecipientForStudent(input.studentId ?? null, input.tenantId));
    const studentName = input.studentName || "Your child";
    const dedupeKey = input.dedupeKey ?? null;

    const baseLog = {
      tenantId: input.tenantId,
      parentId: recipient.parentId,
      studentId: input.studentId ?? null,
      studentName,
      type: input.type,
      subject: input.subject,
      dedupeKey,
    };

    // Per-type email toggle: a disabled type sends no email. Logged as
    // `disabled` (never `sent`, dedupe key not burned, so re-enabling lets
    // a later run send); the in-app portal notification still fires.
    if (input.type !== "test") {
      const toggles = await this.getEmailAlertToggles(input.tenantId);
      if (!toggles[input.type]) {
        await this.logSafely({
          ...baseLog,
          parentEmail: recipient.email,
          status: "disabled" as const,
          error: `Email alerts disabled for type "${input.type}" in tenant settings`,
        });
        await this.notifyInApp(input.tenantId, recipient.authUid, input.type, studentName);
        return { status: "disabled", sent: false, disabled: true, email: recipient.email };
      }
    }

    // Dedupe: never re-send an alert that already went out for this key.
    if (dedupeKey && input.type !== "test") {
      try {
        const alreadySent = await this.deliveryRepo.findSentByDedupeKey(dedupeKey);
        if (alreadySent) {
          return { status: "sent", sent: false, duplicate: true, providerMessageId: alreadySent.providerMessageId ?? null, email: recipient.email };
        }
      } catch (e) {
        logger.error(`[ParentAlertService] dedupe lookup failed for ${dedupeKey}; sending anyway`, { metadata: { error: e } });
      }
    }

    // No email anywhere: log it, notify in-app only, never crash.
    if (!recipient.email) {
      await this.logSafely({ ...baseLog, parentEmail: null, status: "no-email" as const, error: "No parent email on file" });
      await this.notifyInApp(input.tenantId, recipient.authUid, input.type, studentName);
      return { status: "no-email", sent: false, email: null };
    }

    let providerMessageId: string | null = null;
    let sendError: string | null = null;
    try {
      const raw: any = await this.sender(recipient.email, input.subject, input.html);
      const ok = raw === true || (raw && typeof raw === "object" && raw.success !== false);
      if (ok) {
        providerMessageId = raw && typeof raw === "object" ? (raw.id ?? null) : null;
      } else {
        sendError = stringifyError(raw && typeof raw === "object" ? raw.error : raw) || "Email send failed";
      }
    } catch (e) {
      sendError = stringifyError(e);
    }

    if (sendError) {
      logger.error(`[ParentAlertService] email failed (${input.type}) to ${recipient.email}`, { metadata: { error: sendError } });
      await this.logSafely({ ...baseLog, parentEmail: recipient.email, status: "failed" as const, error: sendError });
      await this.notifyInApp(input.tenantId, recipient.authUid, input.type, studentName);
      return { status: "failed", sent: false, error: sendError, email: recipient.email };
    }

    await this.logSafely({
      ...baseLog,
      parentEmail: recipient.email,
      status: "sent" as const,
      providerMessageId,
    });
    await this.notifyInApp(input.tenantId, recipient.authUid, input.type, studentName);
    return { status: "sent", sent: true, providerMessageId, email: recipient.email };
  }

  /**
   * Admin test alert. Sends ONLY to the typed address — no recipient
   * resolution, no dedupe, no in-app notification, never to real parents.
   */
  async sendTestAlert(tenantId: string, to: string, sentBy?: string): Promise<ParentAlertResult> {
    const email = (to || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      throw new Error("A valid test email address is required");
    }
    const { subject, html } = testEmailBody();
    let providerMessageId: string | null = null;
    let sendError: string | null = null;
    try {
      const raw: any = await this.sender(email, subject, html);
      const ok = raw === true || (raw && typeof raw === "object" && raw.success !== false);
      if (ok) {
        providerMessageId = raw && typeof raw === "object" ? (raw.id ?? null) : null;
      } else {
        sendError = stringifyError(raw && typeof raw === "object" ? raw.error : raw) || "Email send failed";
      }
    } catch (e) {
      sendError = stringifyError(e);
    }

    if (sendError) {
      logger.error(`[ParentAlertService] test email failed to ${email}`, { metadata: { error: sendError } });
      await this.logSafely({
        tenantId,
        parentId: null,
        parentEmail: email,
        studentId: null,
        studentName: "Test alert",
        type: "test" as const,
        subject,
        dedupeKey: null,
        status: "failed" as const,
        error: sendError,
      });
      return { status: "failed", sent: false, error: sendError, email };
    }

    await this.logSafely({
      tenantId,
      parentId: null,
      parentEmail: email,
      studentId: null,
      studentName: "Test alert",
      type: "test" as const,
      subject,
      dedupeKey: null,
      status: "sent" as const,
      providerMessageId,
    });
    return { status: "sent", sent: true, providerMessageId, email };
  }

  private async resolveRecipientForStudent(studentId: string | null, tenantId: string): Promise<ParentRecipient> {
    if (!studentId) return { email: null, parentId: null, authUid: null, source: "none" };
    try {
      const student = await this.studentRepo.findById(studentId, tenantId);
      if (!student) return { email: null, parentId: null, authUid: null, source: "none" };
      return this.resolveRecipient(student, tenantId);
    } catch (e) {
      logger.error(`[ParentAlertService] student lookup failed for ${studentId}`, { metadata: { error: e } });
      return { email: null, parentId: null, authUid: null, source: "none" };
    }
  }

  /** Delivery-log writes are best-effort: a failed write is logged loudly but never fails the alert. */
  private async logSafely(entry: Parameters<AlertDeliveryRepository["record"]>[0]): Promise<void> {
    try {
      await this.deliveryRepo.record(entry);
    } catch (e) {
      logger.error("[ParentAlertService] FAILED to write alert delivery log", {
        metadata: { error: e, entry: { ...entry, html: undefined } },
      });
    }
  }

  /** Mirror of the admission-approved in-app pattern: parent portal notifications live under the user doc. */
  private async notifyInApp(
    tenantId: string,
    authUid: string | null,
    type: ParentAlertType,
    studentName: string
  ): Promise<void> {
    if (!authUid) return;
    const titles: Record<ParentAlertType, { title: string; message: string; link: string }> = {
      absence: {
        title: "Absence Alert",
        message: `${studentName} was marked absent today.`,
        link: "/parent/attendance",
      },
      "fee-due": {
        title: "Fee Due",
        message: `A fee payment for ${studentName} is due.`,
        link: "/parent/fees",
      },
      results: {
        title: "Results Published",
        message: `Results for ${studentName} are now available.`,
        link: "/parent/results",
      },
      "payment-receipt": {
        title: "Payment Received",
        message: `Your online fee payment for ${studentName} was received.`,
        link: "/parent/fees",
      },
      test: { title: "Test Alert", message: "Test alert.", link: "/parent/dashboard" },
    };
    const n = titles[type];
    try {
      await this.notificationsRepo.notifyUser(tenantId, authUid, {
        title: n.title,
        message: n.message,
        type: "info",
        isRead: false,
        link: n.link,
        createdAt: new Date().toISOString(),
      });
    } catch (e) {
      logger.error(`[ParentAlertService] in-app notification failed for ${authUid}`, { metadata: { error: e } });
    }
  }
}

export const parentAlertService = new ParentAlertService();
