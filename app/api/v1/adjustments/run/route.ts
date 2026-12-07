export const dynamic = 'force-dynamic';

import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AdjustmentService } from "@/services/adjustment.service";
import type { TenantContext } from "@/types/api";

// POST /api/v1/adjustments/run { leaveId }
// Re-run the auto-assignment for one approved leave (retry after a failure,
// or assign a leave that was approved before this feature shipped). The
// engine is idempotent per slot: already-covered slots are skipped and
// uncovered slots are re-planned.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.adjustments.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const leaveId = String(body?.leaveId || "");
        if (!leaveId) {
          return createErrorResponse(400, "leaveId is required");
        }
        const service = new AdjustmentService();
        const summary = await service.autoAssignForLeave(leaveId, tenantId, user?.uid);
        return createSuccessResponse(summary, {
          message: summary.error
            ? `Auto-assignment failed: ${summary.error}`
            : `Auto-assignment complete: ${summary.assigned} period(s) assigned, ${summary.uncovered.length} uncovered.`,
        });
      })
    )
  )
);
