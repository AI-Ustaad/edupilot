export const dynamic = 'force-dynamic';
import { OnlinePaymentService } from "@/services/online-payment.service";
import { createErrorResponse } from "@/lib/api/response";

// POST /api/v1/payments/callback/easypaisa — Easypay postBackURL.
// PUBLIC by design: Easypay (not a signed-in user) POSTs the payment
// result here. Nothing is trusted until verifyEasypaisaCallback checks
// orderRefNum + amount against the stored transaction and finds a
// confirmable success marker; an unverified payload never touches a fee
// record and the transaction stays pending for admin review in the
// Easypay portal (see lib/payments/easypaisa.ts TO-CONFIRM note).
function feesPageUrl(req: Request, outcome: string, txnId?: string | null): string {
  const base = process.env.NEXT_PUBLIC_BASE_URL || new URL(req.url).origin;
  const qs = new URLSearchParams({ payment: outcome });
  if (txnId) qs.set("txn", txnId);
  return `${base.replace(/\/$/, "")}/parent/fees?${qs.toString()}`;
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const fields: Record<string, string> = {};
    form.forEach((value, key) => {
      fields[key] = String(value);
    });
    const service = new OnlinePaymentService();
    const result = await service.handleCallback("easypaisa", fields);
    const txnId = result.transaction?.id ?? null;
    if (!result.handled) {
      return Response.redirect(feesPageUrl(req, "unverified", txnId), 303);
    }
    return Response.redirect(
      feesPageUrl(req, result.success ? "success" : result.duplicate ? "success" : "failed", txnId),
      303
    );
  } catch (error: any) {
    return createErrorResponse(500, error?.message || "Easypaisa callback failed");
  }
}

export async function GET(req: Request) {
  return Response.redirect(feesPageUrl(req, "unverified"), 303);
}
