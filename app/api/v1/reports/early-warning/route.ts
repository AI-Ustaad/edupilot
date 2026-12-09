// GET /api/v1/reports/early-warning — at-risk students, no AI quota (Top 10 #10)
// Query params: currentTerm, previousTerm, attendanceBelow, minMarkedDays,
// marksDropPct, windowDays. Defaults are the service defaults (75 / 5 / 15 / 30).
export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { EarlyWarningService, DEFAULT_EARLY_WARNING_THRESHOLDS } from "@/services/early-warning.service";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const num = (key: string, fallback: number) => {
          const raw = searchParams.get(key);
          const parsed = raw === null ? NaN : Number(raw);
          return Number.isFinite(parsed) ? parsed : fallback;
        };
        const flags = await new EarlyWarningService().runEarlyWarning(tenantId, {
          currentTerm: searchParams.get("currentTerm") || undefined,
          previousTerm: searchParams.get("previousTerm") || undefined,
          thresholds: {
            attendanceBelow: num("attendanceBelow", DEFAULT_EARLY_WARNING_THRESHOLDS.attendanceBelow),
            minMarkedDays: num("minMarkedDays", DEFAULT_EARLY_WARNING_THRESHOLDS.minMarkedDays),
            marksDropPct: num("marksDropPct", DEFAULT_EARLY_WARNING_THRESHOLDS.marksDropPct),
            windowDays: num("windowDays", DEFAULT_EARLY_WARNING_THRESHOLDS.windowDays),
          },
        });
        return createSuccessResponse({ flags, thresholds: DEFAULT_EARLY_WARNING_THRESHOLDS });
      })
    )
  )
);
