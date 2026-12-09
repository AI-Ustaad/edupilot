// services/online-payment.service.ts
// Online fee payment (feature #3): parent initiates a JazzCash/Easypaisa
// payment for a fee (or one instalment), is redirected to the gateway,
// and the gateway callback settles the fee.
//
// Trust boundaries:
// - initiate() verifies the parent actually owns the student (via
//   ParentsService) and that the amount is exactly the fee's outstanding
//   balance (or the instalment's amount). A parent can never pay another
//   family's fee, and can never invent an amount.
// - handleCallback() NEVER trusts the gateway payload until the gateway
//   signature verifies (JazzCash pp_SecureHash / Easypaisa amount +
//   orderRefNum + success marker). An unverified callback leaves the
//   transaction untouched — no fee record is ever updated from it.
// - Callbacks are idempotent: a duplicate callback for an already-success
//   transaction returns the stored result and does not re-apply payment.
// - Settling a payment updates the fee record exactly like Collect Fee:
//   a payment that clears the balance goes through FeesService.createFee
//   (mints the receipt, writes the ledger entry, publishes FEE_COLLECTED);
//   a partial instalment payment updates amountPaid/amountDue on the fee
//   record and writes its own ledger entry, with the receipt kept on the
//   transaction + instalment (the fee receipt is minted only when the fee
//   is fully paid, same as a partial cash collect).

import { FeesRepository } from "@/repositories/fees.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { PaymentTransactionRepository } from "@/repositories/payment-transaction.repository";
import { InstalmentPlanRepository } from "@/repositories/instalment-plan.repository";
import { PaymentConfigRepository } from "@/repositories/payment-config.repository";
import { ParentsService } from "@/services/parents.service";
import { FeesService } from "@/services/fees.service";
import { LedgerService } from "@/services/ledger.service";
import { InstalmentService } from "@/services/instalment.service";
import { ParentAlertService, paymentReceiptEmailBody } from "@/services/parent-alert.service";
import { getGatewayAvailability, getGatewayCallbackUrl } from "@/lib/payments/gateway-config";
import {
  buildJazzCashCheckoutFields,
  getJazzCashCheckoutUrl,
  getJazzCashConfig,
  verifyJazzCashCallback,
} from "@/lib/payments/jazzcash";
import {
  buildEasypaisaCheckoutFields,
  getEasypaisaCheckoutUrl,
  getEasypaisaConfig,
  verifyEasypaisaCallback,
} from "@/lib/payments/easypaisa";
import type {
  PaymentGateway,
  PaymentTransactionDocument,
} from "@/documents/PaymentTransactionDocument";

export interface InitiatePaymentInput {
  tenantId: string;
  parentUid: string;
  feeId: string;
  gateway: PaymentGateway;
  instalmentId?: string | null;
}

export interface InitiatePaymentResult {
  transaction: PaymentTransactionDocument & { id: string };
  checkoutUrl: string;
  /** Hidden form fields to POST to checkoutUrl. */
  formFields: Record<string, string>;
  amount: number;
}

export interface CallbackResult {
  handled: boolean;
  /** True when this callback was a duplicate of an already-settled payment. */
  duplicate?: boolean;
  success: boolean;
  transaction: (PaymentTransactionDocument & { id: string }) | null;
  error?: string | null;
}

function mintReceiptNumber(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `RCP-${y}${m}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

function newGatewayRef(gateway: PaymentGateway): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return gateway === "jazzcash" ? `TXN${stamp}${rand}` : `EP${stamp}${rand}`;
}

/** Strip anything secret-looking from a stored callback payload. */
export function redactCallbackFields(fields: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (/password|salt|hashkey|secret|private/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

export class OnlinePaymentService {
  private feesRepo: FeesRepository;
  private studentRepo: StudentRepository;
  private txnRepo: PaymentTransactionRepository;
  private plansRepo: InstalmentPlanRepository;
  private configRepo: PaymentConfigRepository;
  private parentsService: ParentsService;
  private feesService: FeesService;
  private ledgerService: LedgerService;
  private instalmentService: InstalmentService;
  private alertService: ParentAlertService;

  constructor(deps?: {
    feesRepo?: FeesRepository;
    studentRepo?: StudentRepository;
    txnRepo?: PaymentTransactionRepository;
    plansRepo?: InstalmentPlanRepository;
    configRepo?: PaymentConfigRepository;
    parentsService?: ParentsService;
    feesService?: FeesService;
    ledgerService?: LedgerService;
    instalmentService?: InstalmentService;
    alertService?: ParentAlertService;
  }) {
    this.feesRepo = deps?.feesRepo ?? new FeesRepository();
    this.studentRepo = deps?.studentRepo ?? new StudentRepository();
    this.txnRepo = deps?.txnRepo ?? new PaymentTransactionRepository();
    this.plansRepo = deps?.plansRepo ?? new InstalmentPlanRepository();
    this.configRepo = deps?.configRepo ?? new PaymentConfigRepository();
    this.parentsService = deps?.parentsService ?? new ParentsService();
    this.feesService = deps?.feesService ?? new FeesService();
    this.ledgerService = deps?.ledgerService ?? new LedgerService();
    this.instalmentService =
      deps?.instalmentService ?? new InstalmentService(this.plansRepo, this.feesRepo);
    this.alertService = deps?.alertService ?? new ParentAlertService();
  }

  async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const fee = (await this.feesRepo.findById(input.feeId, input.tenantId)) as any;
    if (!fee) throw new Error("Fee record not found");
    if (String(fee.status || "").toLowerCase() === "paid") {
      throw new Error("This fee is already paid");
    }
    const isParent = await this.parentsService.isParentOf(input.parentUid, fee.studentId, input.tenantId);
    if (!isParent) throw new Error("This fee does not belong to one of your children");

    const config = await this.configRepo.get(input.tenantId);
    const availability = getGatewayAvailability({
      jazzcashEnabled: config.jazzcashEnabled,
      easypaisaEnabled: config.easypaisaEnabled,
    });
    const status = input.gateway === "jazzcash" ? availability.jazzcash : availability.easypaisa;
    if (!status.enabled) throw new Error(`Online payment via ${input.gateway === "jazzcash" ? "JazzCash" : "Easypaisa"} is not enabled by the school`);
    if (!status.configured) {
      throw new Error(
        `${input.gateway === "jazzcash" ? "JazzCash" : "Easypaisa"} is not configured (missing: ${status.missingEnvVars.join(", ")}). Ask the school admin to set the gateway credentials.`
      );
    }

    let amount: number;
    let planId: string | null = null;
    if (input.instalmentId) {
      const plan = await this.plansRepo.findActiveByFeeId(input.feeId, input.tenantId);
      if (!plan) throw new Error("No active instalment plan for this fee");
      const inst = plan.instalments.find((i) => i.id === input.instalmentId);
      if (!inst) throw new Error("Instalment not found");
      if (inst.status === "paid") throw new Error("This instalment is already paid");
      if (inst.status === "cancelled") throw new Error("This instalment was cancelled");
      amount = inst.amount;
      planId = plan.id!;
    } else {
      const due = Number(fee.amountDue);
      amount = Number.isFinite(due) && due > 0
        ? due
        : Math.max(0, Number(fee.amount ?? 0) - Number(fee.amountPaid ?? 0));
      if (amount <= 0) throw new Error("This fee has no outstanding balance");
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error("Payment amount must be a positive whole number of PKR");
    }

    const gatewayTxnRefNo = newGatewayRef(input.gateway);
    const returnUrl = getGatewayCallbackUrl(input.gateway);
    const txnId = await this.txnRepo.createTransaction(
      {
        tenantId: input.tenantId,
        feeId: input.feeId,
        studentId: fee.studentId,
        studentName: fee.studentName,
        parentId: input.parentUid,
        gateway: input.gateway,
        gatewayTxnRefNo,
        amount,
        instalmentPlanId: planId,
        instalmentId: input.instalmentId ?? null,
        status: "initiated",
        feeMonth: fee.feeMonth,
      },
      input.tenantId
    );
    const transaction = (await this.txnRepo.findById(txnId, input.tenantId)) as
      | (PaymentTransactionDocument & { id: string })
      | null;
    if (!transaction) throw new Error("Payment transaction not found after create");

    let checkoutUrl: string;
    let formFields: Record<string, string>;
    if (input.gateway === "jazzcash") {
      const jc = getJazzCashConfig();
      checkoutUrl = getJazzCashCheckoutUrl(jc);
      formFields = buildJazzCashCheckoutFields(
        {
          txnRefNo: gatewayTxnRefNo,
          amountRupees: amount,
          returnUrl,
          billReference: gatewayTxnRefNo,
          description: `School fee ${fee.feeMonth || ""} — ${fee.studentName || fee.studentId}`,
        },
        jc
      );
    } else {
      const ep = getEasypaisaConfig();
      checkoutUrl = getEasypaisaCheckoutUrl(ep);
      formFields = buildEasypaisaCheckoutFields(
        {
          orderRefNum: gatewayTxnRefNo,
          amountRupees: amount,
          postBackUrl: returnUrl,
          paymentMethod: "MA",
        },
        ep
      );
    }

    return { transaction, checkoutUrl, formFields, amount };
  }

  /**
   * Handle a gateway return/post-back. `rawFields` are the form fields the
   * gateway POSTed. Returns the transaction and whether the payment settled.
   * The caller (route) redirects the parent to the fees page afterwards.
   */
  async handleCallback(
    gateway: PaymentGateway,
    rawFields: Record<string, string>
  ): Promise<CallbackResult> {
    const fields = { ...rawFields };
    let ref: string | null = null;
    let verified = false;
    let success = false;
    let gatewayTxnId: string | null = null;
    let responseCode: string | null = null;
    let responseMessage: string | null = null;
    let error: string | null = null;

    if (gateway === "jazzcash") {
      const result = verifyJazzCashCallback(fields, getJazzCashConfig());
      ref = result.txnRefNo;
      verified = result.valid;
      success = result.success;
      responseCode = result.responseCode;
      responseMessage = result.responseMessage;
      error = result.error;
      gatewayTxnId = fields.pp_TxnRefNo || null;
    } else {
      // Easypaisa: amount is checked against the stored transaction below,
      // so the first pass only extracts the reference.
      ref = fields.orderRefNum || fields.orderId || null;
      gatewayTxnId = ref;
    }

    if (!ref) {
      return { handled: false, success: false, transaction: null, error: "Callback carries no transaction reference" };
    }

    const transaction = await this.txnRepo.findByGatewayRef(ref);
    if (!transaction) {
      return { handled: false, success: false, transaction: null, error: `No payment transaction matches reference ${ref}` };
    }

    // Idempotency: a duplicate callback for an already-settled payment
    // must not re-apply money to the fee record.
    if (transaction.status === "success") {
      return { handled: true, duplicate: true, success: true, transaction };
    }
    if (transaction.status === "failed" || transaction.status === "cancelled") {
      return { handled: true, duplicate: true, success: false, transaction };
    }

    if (gateway === "easypaisa") {
      const result = verifyEasypaisaCallback(fields, transaction.amount);
      verified = result.valid;
      success = result.success;
      responseCode = fields.status || fields.responseCode || null;
      responseMessage = fields.responseMessage || null;
      error = result.error;
    }

    const redacted = redactCallbackFields(fields);
    if (!verified) {
      // Unverified callback: record it, leave the fee record untouched.
      // TO-CONFIRM note (easypaisa.ts): an Easypaisa callback with no
      // confirmable success marker lands here as pending, for the admin
      // to confirm in the Easypay portal.
      await this.txnRepo.update(
        transaction.id!,
        { gatewayResponse: redacted, gatewayResponseCode: responseCode, gatewayResponseMessage: responseMessage },
        transaction.tenantId
      );
      const updated = await this.txnRepo.findById(transaction.id!, transaction.tenantId);
      return { handled: false, success: false, transaction: updated as any, error: error || "Gateway callback could not be verified" };
    }

    if (!success) {
      await this.txnRepo.update(
        transaction.id!,
        {
          status: "failed",
          gatewayResponse: redacted,
          gatewayResponseCode: responseCode,
          gatewayResponseMessage: responseMessage,
          gatewayTransactionId: gatewayTxnId,
        },
        transaction.tenantId
      );
      const updated = await this.txnRepo.findById(transaction.id!, transaction.tenantId);
      return { handled: true, success: false, transaction: updated as any, error: responseMessage || "Gateway reported the payment as failed" };
    }

    // Verified success — settle the payment on the fee record.
    const settled = await this.applySuccessfulPayment(transaction, gatewayTxnId, redacted, responseCode, responseMessage);
    return { handled: true, success: true, transaction: settled };
  }

  /** Settle a verified payment: fee record + instalment + receipt + email. */
  private async applySuccessfulPayment(
    transaction: PaymentTransactionDocument & { id: string },
    gatewayTxnId: string | null,
    gatewayResponse: Record<string, string>,
    responseCode: string | null,
    responseMessage: string | null
  ): Promise<PaymentTransactionDocument & { id: string }> {
    const tenantId = transaction.tenantId;
    const now = new Date();
    const paidAt = now.toISOString();
    const receiptNumber = mintReceiptNumber(now);
    const gatewayLabel = transaction.gateway === "jazzcash" ? "Online / JazzCash" : "Online / Easypaisa";

    const fee = (await this.feesRepo.findById(transaction.feeId, tenantId)) as any;
    if (!fee) throw new Error("Fee record not found for settled payment");
    const priorPaid = Number(fee.amountPaid ?? 0);
    const assessed = Number(fee.amount ?? priorPaid + transaction.amount);
    const newPaid = priorPaid + transaction.amount;
    const remaining = Math.max(0, assessed - newPaid);

    if (remaining <= 0) {
      // Full settlement — same path as Collect Fee: createFee mints the
      // fee receipt, writes the ledger entry and publishes FEE_COLLECTED.
      const settled = await this.feesService.createFee(
        {
          studentId: fee.studentId,
          studentName: fee.studentName,
          feeMonth: fee.feeMonth,
          amount: assessed,
          amountPaid: assessed,
          amountDue: 0,
          status: "paid",
          paymentMethod: gatewayLabel,
          paidAt,
          rollNumber: fee.rollNumber,
          classGrade: fee.classGrade,
          section: fee.section,
          dueDate: fee.dueDate,
          remarks: `Online payment ${transaction.gatewayTxnRefNo} via ${transaction.gateway}`,
        } as any,
        tenantId,
        transaction.parentId ?? undefined
      );
      const feeReceipt = (settled as any)?.receiptNumber || receiptNumber;
      await this.markTransactionSuccess(transaction, gatewayTxnId, gatewayResponse, responseCode, responseMessage, feeReceipt, paidAt);
      if (transaction.instalmentPlanId && transaction.instalmentId) {
        await this.instalmentService.applyInstalmentPayment(
          tenantId, transaction.instalmentPlanId, transaction.instalmentId,
          transaction.id!, feeReceipt, paidAt
        );
      }
    } else {
      // Partial (instalment) payment — fee stays open with the reduced
      // balance; the receipt lives on the transaction + instalment.
      await this.feesRepo.update(
        transaction.feeId,
        { amountPaid: newPaid, amountDue: remaining, status: "partial" },
        tenantId
      );
      try {
        await this.ledgerService.createEntry(
          {
            type: "income",
            description: `Online fee payment (${transaction.gateway}) for ${fee.studentName || fee.studentId} (${fee.feeMonth || ""}) — instalment`,
            amount: transaction.amount,
            tenantId,
            createdBy: transaction.parentId || "system",
          } as any,
          tenantId
        );
      } catch (err) {
        console.warn("[OnlinePaymentService] Failed to record income ledger entry on partial online payment:", err);
      }
      await this.markTransactionSuccess(transaction, gatewayTxnId, gatewayResponse, responseCode, responseMessage, receiptNumber, paidAt);
      if (transaction.instalmentPlanId && transaction.instalmentId) {
        await this.instalmentService.applyInstalmentPayment(
          tenantId, transaction.instalmentPlanId, transaction.instalmentId,
          transaction.id!, receiptNumber, paidAt
        );
      }
    }

    // Payment receipt email (feature #2 alert system, deduped).
    try {
      const student = await this.studentRepo.findById(transaction.studentId, tenantId).catch(() => null);
      const recipient = await this.alertService.resolveRecipient(
        (student as any) ?? { fullName: fee.studentName, parentEmail: fee.email },
        tenantId
      );
      const email = recipient.email || fee.email || null;
      const { subject, html } = paymentReceiptEmailBody(
        fee.studentName || "Your child",
        transaction.amount,
        fee.feeMonth || "",
        receiptNumber,
        transaction.gateway
      );
      await this.alertService.sendAlert({
        tenantId,
        studentId: transaction.studentId,
        studentName: fee.studentName || "Your child",
        type: "payment-receipt",
        subject,
        html,
        dedupeKey: `${tenantId}:payment-receipt:${transaction.id}`,
        recipient: email ? { ...recipient, email } : recipient,
      });
    } catch (err) {
      console.warn("[OnlinePaymentService] Payment receipt email failed (payment itself already settled):", err);
    }

    const updated = await this.txnRepo.findById(transaction.id!, tenantId);
    return updated as PaymentTransactionDocument & { id: string };
  }

  private async markTransactionSuccess(
    transaction: PaymentTransactionDocument & { id: string },
    gatewayTxnId: string | null,
    gatewayResponse: Record<string, string>,
    responseCode: string | null,
    responseMessage: string | null,
    receiptNumber: string,
    paidAt: string
  ): Promise<void> {
    await this.txnRepo.update(
      transaction.id!,
      {
        status: "success",
        gatewayTransactionId: gatewayTxnId,
        gatewayResponse,
        gatewayResponseCode: responseCode,
        gatewayResponseMessage: responseMessage,
        receiptNumber,
        paidAt,
      },
      transaction.tenantId
    );
  }

  async listTransactionsForParent(
    tenantId: string,
    parentUid: string,
    studentId?: string
  ): Promise<(PaymentTransactionDocument & { id: string })[]> {
    const childIds = await this.parentsService.getChildIds(parentUid, tenantId);
    const rows = await this.txnRepo.listByTenant(tenantId, 200);
    return rows.filter(
      (r) => childIds.includes(r.studentId) && (!studentId || r.studentId === studentId)
    );
  }

  async getReceipt(
    tenantId: string,
    parentUid: string,
    transactionId: string
  ): Promise<(PaymentTransactionDocument & { id: string }) | null> {
    const txn = await this.txnRepo.findById(transactionId, tenantId);
    if (!txn) return null;
    const childIds = await this.parentsService.getChildIds(parentUid, tenantId);
    if (!childIds.includes(txn.studentId)) return null;
    return txn as PaymentTransactionDocument & { id: string };
  }
}
