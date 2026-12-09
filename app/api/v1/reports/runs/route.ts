// GET /api/v1/reports/runs — run history for the tenant (Top 10 #10)
export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ReportRunRepository } from "@/repositories/report-run.repository";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const limit = Math.min(Math.max(Number(searchParams.get("limit") || 100) || 100, 1), 200);
        const runs = await new ReportRunRepository().listByTenant(tenantId, limit);
        return createSuccessResponse({ runs });
      })
    )
  )
);
