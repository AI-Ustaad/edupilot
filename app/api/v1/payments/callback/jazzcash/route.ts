export const dynamic = 'force-dynamic';
import { OnlinePaymentService } from "@/services/online-payment.service";
import { createErrorResponse } from "@/lib/api/response";
import { withRateLimit } from "@/route-helpers";
import { standardRateLimit } from "@/lib/ratelimit";

// POST /api/v1/payments/callback/jazzcash — JazzCash return URL.
// PUBLIC by design: JazzCash (not a signed-in user) POSTs the payment
// result here as form fields. Nothing is trusted until
// verifyJazzCashCallback checks pp_SecureHash; an unverified payload
// never touches a fee record. After handling, the parent is redirected
// to the fees page with the outcome — the gateway POST becomes a GET
// the parent can actually see.
function feesPageUrl(req: Request, outcome: string, txnId?: string | null): string {
  const base = process.env.NEXT_PUBLIC_BASE_URL || new URL(req.url).origin;
  const qs = new URLSearchParams({ payment: outcome });
  if (txnId) qs.set("txn", txnId);
  return `${base.replace(/\/$/, "")}/parent/fees?${qs.toString()}`;
}

async function jazzcashCallbackHandler(req: Request) {
  try {
    const form = await req.formData();
    const fields: Record<string, string> = {};
    form.forEach((value, key) => {
      fields[key] = String(value);
    });
    const service = new OnlinePaymentService();
    const result = await service.handleCallback("jazzcash", fields);
    const txnId = result.transaction?.id ?? null;
    if (!result.handled) {
      // Unverified or unknown reference: do not claim success. The
      // transaction (if found) stays initiated/pending for admin review.
      return Response.redirect(feesPageUrl(req, "unverified", txnId), 303);
    }
    return Response.redirect(
      feesPageUrl(req, result.success ? "success" : result.duplicate ? "success" : "failed", txnId),
      303
    );
  } catch (error: any) {
    return createErrorResponse(500, error?.message || "JazzCash callback failed");
  }
}

// JazzCash may also GET the return URL in some flows; treat it as a
// failed/unverified return rather than silently accepting it.
export async function GET(req: Request) {
  return Response.redirect(feesPageUrl(req, "unverified"), 303);
}

// T9: per-IP limit (30/min) on the public gateway callback. No origin
// check: the gateway (not a browser) POSTs here; the payload is only
// trusted after verifyJazzCashCallback checks pp_SecureHash.
export const POST = withRateLimit(standardRateLimit)(jazzcashCallbackHandler);
