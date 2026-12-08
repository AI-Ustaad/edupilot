export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { PaymentTransactionRepository } from "@/repositories/payment-transaction.repository";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/payments/transactions — all online-payment attempts
// for the tenant, newest first (the transactions log on the admin page).
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.payments.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const limit = Math.min(Math.max(Number(searchParams.get("limit") || 100) || 100, 1), 200);
        const repo = new PaymentTransactionRepository();
        const transactions = await repo.listByTenant(tenantId, limit);
        return createSuccessResponse({ transactions });
      })
    )
  )
);
