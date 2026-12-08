export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { InstalmentService } from "@/services/instalment.service";
import { ParentsService } from "@/services/parents.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/parents/fees/plans — active instalment plans for the
// parent's children (?feeId= narrows to one fee). Server-filtered to the
// parent's children; a parent can never see another family's plans.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const feeId = url.searchParams.get('feeId') || undefined;
        const parentService = new ParentsService();
        const childIds = await parentService.getChildIds(user.uid, tenantId);
        if (childIds.length === 0) return createSuccessResponse([]);
        const service = new InstalmentService();
        const plans = await service.listPlans(tenantId, { feeId, status: "active" });
        return createSuccessResponse(plans.filter((p) => childIds.includes(p.studentId)));
      })
    )
  )
);
