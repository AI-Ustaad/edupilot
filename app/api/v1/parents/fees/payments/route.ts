export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { OnlinePaymentService } from "@/services/online-payment.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/parents/fees/payments — the parent's own online-payment
// transactions (receipts), newest first. Server-filtered to the parent's
// children; a parent can never see another family's payments.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') || undefined;
        const service = new OnlinePaymentService();
        const rows = await service.listTransactionsForParent(tenantId, user.uid, studentId);
        return createSuccessResponse(rows);
      })
    )
  )
);
