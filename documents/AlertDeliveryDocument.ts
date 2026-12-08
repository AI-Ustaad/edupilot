// documents/AlertDeliveryDocument.ts
// One row per parent-alert attempt (email channel). The log is the audit trail
// for feature #2 (parent email alerts): it records what was sent, what failed
// and what had no address — so a failed send is never silently swallowed —
// and it is the dedupe store (a `sent` row for a dedupeKey blocks re-sends).

export type ParentAlertType = "absence" | "fee-due" | "results" | "test" | "payment-receipt";

export type AlertDeliveryStatus = "sent" | "failed" | "no-email";

export interface AlertDeliveryDocument {
  id?: string;
  tenantId: string;
  parentId?: string | null;
  parentEmail?: string | null;
  studentId?: string | null;
  studentName?: string;
  type: ParentAlertType;
  channel: "email";
  status: AlertDeliveryStatus;
  providerMessageId?: string | null;
  error?: string | null;
  subject?: string;
  dedupeKey?: string | null;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}
