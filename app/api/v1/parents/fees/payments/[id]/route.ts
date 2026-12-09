export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { OnlinePaymentService } from "@/services/online-payment.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

function getIdFromUrl(req: Request): string {
  const url = new URL(req.url);
  const segments = url.pathname.split("/");
  return segments[segments.length - 1];
}

// GET /api/v1/parents/fees/payments/[id] — one receipt. The service
// returns null unless the transaction belongs to one of the parent's
// children, so a forged id reveals nothing.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const id = getIdFromUrl(req);
        const service = new OnlinePaymentService();
        const txn = await service.getReceipt(tenantId, user.uid, id);
        if (!txn) return createErrorResponse(404, "Receipt not found");
        return createSuccessResponse(txn);
      })
    )
  )
);
