// documents/PaymentTransactionDocument.ts
// Online fee payments (feature #3): one row per payment attempt initiated
// from the parent portal, plus instalment plans and the per-tenant payment
// config. Top-level collections, tenant-scoped by the `tenantId` field
// (same pattern as `parents` / `alert_deliveries`). Repositories use
// single-field equality queries only and sort in memory — a compound
// where() would fail in production with FAILED_PRECONDITION until an
// index is deployed (see alert-delivery.repository.ts).
//
// SECURITY: no gateway secret is ever stored here. The transaction keeps
// the gateway's reference + response code + a redacted copy of the
// callback fields (the signature hash itself is safe to store; it is not
// a secret). Merchant IDs, passwords, salts and hash keys live ONLY in
// environment variables (see lib/payments/gateway-config.ts).

export type PaymentGateway = "jazzcash" | "easypaisa";

export type PaymentTransactionStatus =
  | "initiated" // checkout form built, parent sent to the gateway
  | "pending" // gateway says the payment is in flight (reserved)
  | "success" // verified callback: money confirmed, fee record updated
  | "failed" // gateway returned a failure code
  | "cancelled"; // parent abandoned / gateway cancelled

export interface PaymentTransactionDocument {
  id?: string;
  tenantId: string;
  /** Fee record this payment is for (fees collection doc id). */
  feeId: string;
  studentId: string;
  studentName?: string;
  /** Auth UID of the paying parent. */
  parentId?: string | null;
  gateway: PaymentGateway;
  /** Our reference sent to the gateway (JazzCash pp_TxnRefNo / Easypaisa orderRefNum). */
  gatewayTxnRefNo: string;
  /** Amount in whole PKR. */
  amount: number;
  /** Instalment being paid, when this payment is for one instalment. */
  instalmentPlanId?: string | null;
  instalmentId?: string | null;
  status: PaymentTransactionStatus;
  /** Gateway's own transaction id from the callback, when present. */
  gatewayTransactionId?: string | null;
  /** Gateway response code (e.g. JazzCash pp_ResponseCode "000"). */
  gatewayResponseCode?: string | null;
  gatewayResponseMessage?: string | null;
  /** Callback fields as received, with any secret-looking value removed. */
  gatewayResponse?: Record<string, string> | null;
  /** Receipt minted when the payment settled (same RCP- style as Collect Fee). */
  receiptNumber?: string | null;
  paidAt?: string | null;
  feeMonth?: string;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}

export type InstalmentStatus = "due" | "paid" | "overdue" | "cancelled";

export interface Instalment {
  /** Stable id inside the plan: `${planId}-inst-1` etc. */
  id: string;
  number: number;
  /** Amount in whole PKR. */
  amount: number;
  /** Due date, YYYY-MM-DD. */
  dueDate: string;
  status: InstalmentStatus;
  paidAt?: string | null;
  transactionId?: string | null;
  receiptNumber?: string | null;
}

export type InstalmentPlanStatus = "active" | "completed" | "cancelled";

export interface InstalmentPlanDocument {
  id?: string;
  tenantId: string;
  feeId: string;
  studentId: string;
  studentName?: string;
  feeMonth?: string;
  /** Fee amount outstanding when the plan was created, whole PKR. */
  totalAmount: number;
  paidAmount: number;
  instalmentCount: number;
  instalments: Instalment[];
  status: InstalmentPlanStatus;
  createdBy?: string | null;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}

/** Per-tenant admin toggles. Stored as the doc `payment_config/{tenantId}`. */
export interface PaymentConfigDocument {
  id?: string;
  tenantId: string;
  jazzcashEnabled: boolean;
  easypaisaEnabled: boolean;
  /** Fee/instalment reminder emails on/off (default on). */
  remindersEnabled: boolean;
  updatedBy?: string | null;
  updatedAt?: any;
  [key: string]: any;
}

export const DEFAULT_PAYMENT_CONFIG: Omit<PaymentConfigDocument, "tenantId"> = {
  jazzcashEnabled: false,
  easypaisaEnabled: false,
  remindersEnabled: true,
};
