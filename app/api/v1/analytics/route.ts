export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse } from "@/lib/api/response";
import { AnalyticsService } from "@/services/analytics.service";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.analytics.view)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new AnalyticsService();
        // B28 follow-up: optional ?month= ("November 2026") scopes the
        // fee figures and the trend to that fee month; without it the
        // service defaults to the latest month with a collection.
        const month = new URL(req.url).searchParams.get("month") || undefined;
        const data = await service.getTenantAnalytics(tenantId, month);
        return createSuccessResponse(data);
      })
    )
  )
);
