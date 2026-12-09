export const dynamic = 'force-dynamic';
import { withAuth, withErrorHandler } from "@/route-helpers";
import { isSuperAdmin } from "@/lib/auth/rbac-guard";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AnalyticsService } from "@/services/analytics.service";

export const GET = withErrorHandler(
  withAuth(async (req: Request, context: any) => {
    const user = context?.user;
    if (!user || !isSuperAdmin(user.role)) {
      return createErrorResponse(403, "Forbidden: Super Admin access required");
    }

    const service = new AnalyticsService();
    const url = new URL(req.url);
    const tenantId = url.searchParams.get("tenantId") || "";
    const month = url.searchParams.get("month") || undefined;

    // B28 follow-up — the old route returned { tenants: [...] } while
    // the page reads flat fields (totalStudents, totalRevenue, trend),
    // so the page showed 0/0/0 with empty charts, and the tenant/date
    // filters did nothing. Now a selected tenant returns that tenant's
    // flat month-scoped analytics (the same figures the admin page
    // shows); Global aggregates every tenant's default-month figures.
    // (The startDate/endDate params stay ignored — pre-existing; the
    // trend is month-scoped now.)
    if (tenantId) {
      const data = await service.getTenantAnalytics(tenantId, month);
      return createSuccessResponse(data);
    }

    const perTenant = await service.getAllTenantsAnalytics();
    const trendByDate = new Map<string, { date: string; students: number; revenue: number }>();
    let students = 0;
    let staff = 0;
    let feesCollected = 0;
    let feesPending = 0;
    let feesGross = 0;
    let feeRecords = 0;
    for (const t of perTenant) {
      students += t.students || 0;
      staff += t.staff || 0;
      feesCollected += t.feesCollected ?? t.revenue ?? 0;
      feesPending += t.feesPending ?? 0;
      feesGross += t.feesGross ?? 0;
      feeRecords += t.feeRecords ?? 0;
      for (const p of t.trend || []) {
        const cur = trendByDate.get(p.date) || { date: p.date, students: 0, revenue: 0 };
        cur.students += p.students || 0;
        cur.revenue += p.revenue || 0;
        trendByDate.set(p.date, cur);
      }
    }
    const trend = [...trendByDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    return createSuccessResponse({
      tenantId: "all",
      name: "All schools",
      students,
      staff,
      revenue: feesCollected,
      totalStudents: students,
      totalStaff: staff,
      totalRevenue: feesCollected,
      activeUsers: students + staff,
      trend,
      feeMonth: "All schools",
      feeMonths: [],
      feesCollected,
      feesPending,
      feesGross,
      feeRecords,
    });
  })
);
