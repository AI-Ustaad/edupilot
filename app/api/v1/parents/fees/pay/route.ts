export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler, withOriginCheck, withRateLimit } from "@/route-helpers";
import { standardRateLimit } from "@/lib/ratelimit";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { OnlinePaymentService } from "@/services/online-payment.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// POST /api/v1/parents/fees/pay — initiate an online fee payment.
// Body: { feeId, gateway: "jazzcash" | "easypaisa", instalmentId? }.
// Returns the gateway checkout URL + signed hidden form fields; the
// parent page auto-submits them to the gateway. No money moves here —
// the fee record is only updated by the verified gateway callback.
const payHandler = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const feeId = String(body?.feeId || "");
        const gateway = body?.gateway;
        const instalmentId = body?.instalmentId ? String(body.instalmentId) : null;
        if (!feeId) return createErrorResponse(400, "feeId is required");
        if (gateway !== "jazzcash" && gateway !== "easypaisa") {
          return createErrorResponse(400, "gateway must be jazzcash or easypaisa");
        }
        try {
          const service = new OnlinePaymentService();
          const result = await service.initiate({
            tenantId,
            parentUid: user.uid,
            feeId,
            gateway,
            instalmentId,
          });
          return createSuccessResponse({
            transactionId: result.transaction.id,
            gateway,
            checkoutUrl: result.checkoutUrl,
            formFields: result.formFields,
            amount: result.amount,
            currency: "PKR",
          });
        } catch (e: any) {
          const message = e?.message || "Could not initiate payment";
          const status = /not (enabled|configured)|does not belong|already paid|no outstanding|not found/i.test(message) ? 400 : 500;
          return createErrorResponse(status, message);
        }
      })
    )
  )
);

// T9: CSRF origin check, then per-IP limit (30/min) on payment initiation.
export const POST = withOriginCheck(withRateLimit(standardRateLimit)(payHandler));
