// lib/fees/archive.ts
// Which fee-ledger rows may be archived from the UI.
//
// A paid (or partial) fee record is proof of money collected (N33) —
// deleting it would destroy the payment trail. The archive action is
// therefore only ever offered on pending rows, which carry no payment.
// The DELETE endpoint itself enforces PERMISSIONS.fees.delete; this is
// the UI-side gate.
export function isArchivableFeeRecord(fee: { status?: string | null }): boolean {
  return (fee.status || "pending").toLowerCase() === "pending";
}
