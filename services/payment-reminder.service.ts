// services/payment-reminder.service.ts
// Instalment due + overdue reminders (feature #3). Runs inside the
// existing daily fee-reminder job (see app/api/v1/jobs/fee-reminder).
//
// Channel: email ONLY, through the #2 ParentAlertService (same recipient
// resolution, same dedupe store, same delivery log as fee-due alerts).
// SMS and WhatsApp are stubbed hooks (lib/payments/notify-channels.ts) —
// they are called, they report "not connected", and they never block the
// email. One reminder per instalment per state: a "due soon" reminder
// (due within the next 3 days, dedupeKey includes the due date) and one
// "overdue" reminder per instalment (dedupeKey has no date, so the parent
// is not re-mailed every day). Reminders are skipped entirely when the
// tenant's payment config has remindersEnabled = false.

import { InstalmentPlanRepository } from "@/repositories/instalment-plan.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { TenantRepository } from "@/repositories/tenant.repository";
import { PaymentConfigRepository } from "@/repositories/payment-config.repository";
import { InstalmentService, todayIso } from "@/services/instalment.service";
import { ParentAlertService, instalmentDueEmailBody } from "@/services/parent-alert.service";
import { sendSmsReminder, sendWhatsAppReminder } from "@/lib/payments/notify-channels";
import { logger } from "@/lib/logger/logger";

export interface PaymentReminderResult {
  processed: number;
  sent: number;
  failed: number;
  noEmail: number;
  /** SMS/WhatsApp attempts that hit the not-connected stub. */
  smsSkipped: number;
  whatsappSkipped: number;
}

/** Days before the due date that a "due soon" reminder goes out. */
export const INSTALMENT_DUE_SOON_DAYS = 3;

function daysBetween(aIso: string, bIso: string): number {
  const a = new Date(`${aIso}T00:00:00Z`).getTime();
  const b = new Date(`${bIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

export class PaymentReminderService {
  private plansRepo: InstalmentPlanRepository;
  private feesRepo: FeesRepository;
  private studentRepo: StudentRepository;
  private tenantRepo: TenantRepository;
  private configRepo: PaymentConfigRepository;
  private instalmentService: InstalmentService;
  private alertService: ParentAlertService;

  constructor(
    plansRepo?: InstalmentPlanRepository,
    feesRepo?: FeesRepository,
    studentRepo?: StudentRepository,
    tenantRepo?: TenantRepository,
    configRepo?: PaymentConfigRepository,
    alertService?: ParentAlertService
  ) {
    this.plansRepo = plansRepo ?? new InstalmentPlanRepository();
    this.feesRepo = feesRepo ?? new FeesRepository();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.tenantRepo = tenantRepo ?? new TenantRepository();
    this.configRepo = configRepo ?? new PaymentConfigRepository();
    this.instalmentService = new InstalmentService(this.plansRepo, this.feesRepo);
    // Share this service's student repo with the alert service so recipient
    // resolution reads the same student records (and the same mocks in tests).
    this.alertService = alertService ?? new ParentAlertService(undefined, undefined, this.studentRepo);
  }

  async sendReminders(now: Date = new Date()): Promise<PaymentReminderResult> {
    const today = todayIso(now);
    const tenants = await this.tenantRepo.listAll();
    const result: PaymentReminderResult = {
      processed: 0,
      sent: 0,
      failed: 0,
      noEmail: 0,
      smsSkipped: 0,
      whatsappSkipped: 0,
    };

    for (const tenant of tenants) {
      const tenantId = tenant.id!;
      const config = await this.configRepo.get(tenantId).catch(() => null);
      if (config && config.remindersEnabled === false) continue;

      // Derive "overdue" from the date first, so the reminder below sees it.
      await this.instalmentService.markOverdueForTenant(tenantId, now).catch((e) => {
        logger.error("[PaymentReminderService] markOverdue failed", { metadata: { error: e, tenantId } });
      });

      const plans = await this.plansRepo.listActiveByTenant(tenantId);
      for (const plan of plans) {
        const fee = (await this.feesRepo.findById(plan.feeId, tenantId).catch(() => null)) as any;
        if (!fee) continue;
        const student = (await this.studentRepo.findById(plan.studentId, tenantId).catch(() => null)) as any;
        const studentName =
          student?.fullName || student?.name || plan.studentName || fee.studentName || "Your child";

        for (const inst of plan.instalments) {
          if (inst.status === "paid" || inst.status === "cancelled") continue;
          const daysUntilDue = daysBetween(today, inst.dueDate);
          const overdue = inst.status === "overdue" || daysUntilDue < 0;
          const dueSoon = !overdue && daysUntilDue <= INSTALMENT_DUE_SOON_DAYS;
          if (!overdue && !dueSoon) continue;

          const { subject, html } = instalmentDueEmailBody(
            studentName,
            inst.number,
            plan.instalmentCount,
            inst.amount,
            plan.feeMonth || fee.feeMonth || "the current billing period",
            inst.dueDate,
            overdue
          );
          const dedupeKey = overdue
            ? `${tenantId}:instalment-overdue:${plan.id}:${inst.id}`
            : `${tenantId}:instalment-due:${plan.id}:${inst.id}:${inst.dueDate}`;

          const recipient = await this.alertService.resolveRecipient(student ?? {}, tenantId);
          const email = recipient.email || fee.email || null;
          const effectiveRecipient = email
            ? { ...recipient, email, source: recipient.email ? recipient.source : ("student" as const) }
            : recipient;

          const outcome = await this.alertService.sendAlert({
            tenantId,
            studentId: plan.studentId,
            studentName,
            type: "fee-due",
            subject,
            html,
            dedupeKey,
            recipient: effectiveRecipient,
          });

          result.processed++;
          if (outcome.status === "sent" && outcome.sent) result.sent++;
          else if (outcome.status === "failed") result.failed++;
          else if (outcome.status === "no-email") result.noEmail++;

          // SMS / WhatsApp hooks (stubbed — see notify-channels.ts). They
          // never throw and never block the email above; a connected
          // provider later just flips `sent` to true.
          if (email || recipient.parentId) {
            const phone = (student as any)?.guardianPhone || (student as any)?.parentPhone || "";
            const message = `${subject} — ${studentName}, Rs. ${inst.amount}, due ${inst.dueDate}.`;
            const sms = await sendSmsReminder(phone, message).catch(() => null);
            if (sms && !sms.sent) result.smsSkipped++;
            const wa = await sendWhatsAppReminder(phone, message).catch(() => null);
            if (wa && !wa.sent) result.whatsappSkipped++;
          }
        }
      }
    }

    return result;
  }
}
