export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { gapInsights, reconcileStatement } from "@/lib/gap/service";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.fees.view)(async (_req: Request, { tenantId }: TenantContext) =>
    createSuccessResponse(await gapInsights(tenantId)))
)));
// POST = statement reconciliation { statement: [{reference, amount}] }
export const POST = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.fees.manage)(async (req: Request, { tenantId }: TenantContext) => {
    const body = await req.json().catch(() => null);
    if (!Array.isArray(body?.statement)) return createErrorResponse(400, "statement array required");
    return createSuccessResponse(await reconcileStatement(tenantId, body.statement));
  })
)));
