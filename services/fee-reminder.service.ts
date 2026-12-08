// services/fee-reminder.service.ts
// Overdue fee reminders (feature #2, fee-due alert). "Due" follows the
// existing fee model: a fee record whose status is unpaid/pending/overdue
// and whose dueDate is before today (findWithFilters { paid: false,
// dueBefore: today }). One alert per fee record — a `sent` delivery-log row
// for the fee dedupes the daily cron, so parents are not re-mailed every day.
//
// Recipient resolution and delivery logging go through ParentAlertService:
// portal parent doc first, then the student record's guardian/parent email,
// then the fee record's own email field as a last fallback. A parent with
// no email anywhere is logged as `no-email` and still gets the in-app
// notification; nothing is ever sent to a wrong address.
import { FeesRepository } from "@/repositories/fees.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { TenantRepository } from "@/repositories/tenant.repository";
import { ParentAlertService, feeDueEmailBody } from "@/services/parent-alert.service";

export interface FeeReminderResult {
  /** Overdue fees handled (sent + failed + no-email). */
  processed: number;
  sent: number;
  failed: number;
  noEmail: number;
}

export class FeeReminderService {
  private feesRepo: FeesRepository;
  private studentRepo: StudentRepository;
  private tenantRepo: TenantRepository;
  private alertService: ParentAlertService;

  constructor(
    feesRepo?: FeesRepository,
    studentRepo?: StudentRepository,
    tenantRepo?: TenantRepository,
    alertService?: ParentAlertService
  ) {
    this.feesRepo = feesRepo ?? new FeesRepository();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.tenantRepo = tenantRepo ?? new TenantRepository();
    // Share this service's student repo with the alert service so recipient
    // resolution reads the same student records (and the same mocks in tests).
    this.alertService = alertService ?? new ParentAlertService(undefined, undefined, this.studentRepo);
  }

  async sendReminders(): Promise<FeeReminderResult> {
    const today = new Date().toISOString().slice(0, 10);
    const tenants = await this.tenantRepo.listAll();
    const result: FeeReminderResult = { processed: 0, sent: 0, failed: 0, noEmail: 0 };

    for (const tenant of tenants) {
      const tenantId = tenant.id!;
      const overdueFees = await this.feesRepo.findWithFilters(tenantId, { paid: false, dueBefore: today });

      for (const fee of overdueFees) {
        const feeData = fee as any;
        if (!feeData.studentId) continue;

        // Calculate true outstanding balance reliably (DEF-012)
        const totalAmount = Number(feeData.totalAmount ?? feeData.amount ?? feeData.amountDue ?? feeData.amountPaid ?? 0);
        const paidAmount = (feeData.status === "unpaid" || feeData.status === "pending" || feeData.status === "overdue")
          ? Number(feeData.paidAmount ?? 0)
          : Number(feeData.amountPaid ?? 0);
        const discount = Number(feeData.discount ?? 0);
        const dueAmount = Math.max(0, totalAmount - paidAmount - discount) || Number(feeData.amount ?? feeData.amountPaid ?? 0);

        if (dueAmount <= 0) continue;

        const student = await this.studentRepo.findById(feeData.studentId, tenantId);
        const studentData = student as any;
        const studentName =
          studentData?.fullName || studentData?.name || feeData.studentName || "Your child";

        // Resolve the parent email (portal parent doc first). The fee
        // record's own email field is only a last fallback.
        const recipient = await this.alertService.resolveRecipient(studentData ?? {}, tenantId);
        const email = recipient.email || feeData.email || null;
        const effectiveRecipient = email ? { ...recipient, email, source: recipient.email ? recipient.source : ("student" as const) } : recipient;

        const feeMonth = feeData.feeMonth || "the current billing period";
        const dueDate = feeData.dueDate || "the due date";
        const { subject, html } = feeDueEmailBody(studentName, dueAmount, feeMonth, dueDate);

        const outcome = await this.alertService.sendAlert({
          tenantId,
          studentId: feeData.studentId,
          studentName,
          type: "fee-due",
          subject,
          html,
          dedupeKey: `${tenantId}:fee-due:${feeData.id}`,
          recipient: effectiveRecipient,
        });

        result.processed++;
        if (outcome.status === "sent" && outcome.sent) result.sent++;
        else if (outcome.status === "failed") result.failed++;
        else if (outcome.status === "no-email") result.noEmail++;
        // outcome.duplicate counts as already handled: processed, but not
        // re-sent — it is neither sent nor failed this run.
      }
    }

    return result;
  }
}
