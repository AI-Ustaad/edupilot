export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { InstalmentService } from "@/services/instalment.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/payments/plans — instalment plans for the tenant
// (?feeId= / ?studentId= / ?status= narrow it down).
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.payments.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const service = new InstalmentService();
        const plans = await service.listPlans(tenantId, {
          feeId: searchParams.get("feeId") || undefined,
          studentId: searchParams.get("studentId") || undefined,
          status: searchParams.get("status") || undefined,
        });
        return createSuccessResponse({ plans });
      })
    )
  )
);

// POST /api/v1/admin/payments/plans — split a fee into instalments.
// Body: { feeId, instalmentCount (2–12), firstDueDate: "YYYY-MM-DD" }.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.payments.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const feeId = String(body?.feeId || "");
        const instalmentCount = Number(body?.instalmentCount);
        const firstDueDate = String(body?.firstDueDate || "");
        if (!feeId || !firstDueDate) {
          return createErrorResponse(400, "feeId and firstDueDate are required");
        }
        try {
          const service = new InstalmentService();
          const plan = await service.createPlan({
            tenantId,
            feeId,
            instalmentCount,
            firstDueDate,
            createdBy: user.uid,
          });
          return createSuccessResponse(plan, { message: "Instalment plan created" });
        } catch (e: any) {
          return createErrorResponse(400, e?.message || "Could not create instalment plan");
        }
      })
    )
  )
);
