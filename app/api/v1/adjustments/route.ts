export const dynamic = 'force-dynamic';

import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AdjustmentService } from "@/services/adjustment.service";
import type { TenantContext } from "@/types/api";

// GET /api/v1/adjustments?date=YYYY-MM-DD
// Assignments for one date (default today) plus the per-teacher debt ledger.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.adjustments.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const date = searchParams.get("date") || new Date().toISOString().slice(0, 10);
        const service = new AdjustmentService();
        const [assignments, debts] = await Promise.all([
          service.getAssignmentsForDate(date, tenantId),
          service.getDebts(tenantId),
        ]);
        return createSuccessResponse({ date, assignments, debts });
      })
    )
  )
);
