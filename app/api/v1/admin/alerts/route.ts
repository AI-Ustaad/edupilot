export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/alerts — delivery log for parent email alerts
// (feature #2). Admin-only: every alert attempt (sent / failed /
// no-email) with provider message id or error, newest first.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.alerts.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const limit = Math.min(Math.max(Number(searchParams.get("limit") || 100) || 100, 1), 200);
        const repo = new AlertDeliveryRepository();
        const deliveries = await repo.listByTenant(tenantId, limit);
        return createSuccessResponse({ deliveries });
      })
    )
  )
);
