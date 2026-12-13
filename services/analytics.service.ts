// services/analytics.service.ts
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { FeesService } from "@/services/fees.service";
import { TenantRepository } from "@/repositories/tenant.repository";
import { DashboardService } from "@/services/dashboard.service";
import { computeDailyCollected, computeFeeSummary, filterFeesByMonth, listFeeMonths, resolveAnalyticsFeeMonth } from "@/lib/aggregations/shared-metrics";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import type { IAnalyticsService, TenantAnalytics } from "@/interfaces/IAnalyticsService";

export class AnalyticsService implements IAnalyticsService {
  private studentRepo: StudentRepository;
  private staffRepo: StaffRepository;
  private feesService: FeesService;
  private tenantRepo: TenantRepository;

  constructor() {
    this.studentRepo = new StudentRepository();
    this.staffRepo = new StaffRepository();
    this.feesService = new FeesService();
    this.tenantRepo = new TenantRepository();
  }

  /**
   * B28 follow-up — month-scoped fee figures.
   *
   * The headline used to be the Dashboard's latest-billing-month
   * collected (December 2026 → Rs 0) while the trend spanned ALL
   * payments, so the bars never summed to the headline and the page
   * showed no labelled Collected / Pending / Records figure at all.
   *
   * Now the figures AND the trend scope to one fee month: `month`
   * selects it (validated against the months actually present), and
   * the default is the latest month with any collection, else the
   * latest month with records. On live data that is November 2026
   * (Collected 5,000 / Pending 240,000 / 49 records; one trend bar,
   * 11-22 = 5,000). `totalRevenue` / `revenue` are the selected
   * month's collected, so the old card and the new labelled cards
   * always agree.
   */
  async getTenantAnalytics(tenantId: string, month?: string): Promise<TenantAnalytics> {
    const dashboardService = new DashboardService();
    const dashData = await dashboardService.getDashboardData(tenantId).catch(() => null);

    // F4: no invented fallback. The old `catch(() => 50)` / `?? 50` and
    // `catch(() => 10)` / `?? 10` fabricated the exact figures the 9 Dec
    // 2026 verification saw (50 students / 10 staff) whenever the
    // dashboard fetch yielded no count and the count query failed — and
    // the Analytics page had the same `?? 50` / `?? 10`. A count that
    // cannot be computed is honestly 0, the same as the Dashboard's own
    // error path (which returns all-zero figures). The staff fallback
    // uses the same rule as the Dashboard (countActive), so the two
    // surfaces can never disagree even on this path.
    const students = Number(dashData?.students ?? (await this.studentRepo.count(tenantId).catch(() => 0)) ?? 0);
    const staff = Number(dashData?.staff ?? (await this.staffRepo.countActive(tenantId).catch(() => 0)) ?? 0);
    // Honest: no login-activity tracking exists, so activeUsers is NOT
    // students+staff. Report 0 = not tracked; UI labels it accordingly.
    const activeUsers = 0;

    // T6: the displayed school name comes from the tenant's own stored
    // data (tenant doc, then published configuration), never a literal.
    const { name } = await resolveSchoolDisplay(tenantId);

    // B28 — the trend must show what was actually collected ON each date,
    // never the running total. The old code repeated the current total
    // collected on every attendance-marked day (three Rs 10,000 bars for
    // Rs 10,000 total collected). Daily figures come from the same
    // reconciled fee records the Fees page lists (listFees), so the bars
    // sum to the Collected total and every bar's date is a real payment
    // date. `students` stays the current enrollment level per bar:
    // enrollment is a level, not a daily flow. No fabricated fallback:
    // with no payments the trend is empty and the page shows an honest
    // empty state.
    const feePage = await this.feesService
      .listFees(tenantId, undefined, 1, 500)
      .catch(() => null);
    const allFees = feePage?.data || [];

    // Month scope: the requested month when it exists in the data,
    // else the latest month with a collection, else the latest month
    // with records. An unknown requested month falls back to the
    // default instead of rendering an empty month.
    const feeMonths = listFeeMonths(allFees);
    const defaultMonth = resolveAnalyticsFeeMonth(allFees);
    const feeMonth = (month && feeMonths.includes(month)) ? month : defaultMonth;
    const monthFees = feeMonth ? filterFeesByMonth(allFees, feeMonth) : [];
    const feeSummary = computeFeeSummary(monthFees);
    const revenue = feeSummary.totalCollected;
    const trend = computeDailyCollected(monthFees).map((d) => ({
      date: d.date,
      students,
      revenue: d.revenue,
    }));

    return {
      tenantId,
      name,
      students,
      staff,
      revenue,
      totalStudents: students,
      totalStaff: staff,
      totalRevenue: revenue,
      activeUsers,
      trend,
      feeMonth: feeMonth ?? undefined,
      feeMonths,
      feesCollected: feeSummary.totalCollected,
      feesPending: feeSummary.totalPending,
      feesGross: feeSummary.grossTotal,
      feeRecords: feeSummary.totalRecords,
    };
  }

  async getAllTenantsAnalytics(): Promise<TenantAnalytics[]> {
    const tenants = await this.tenantRepo.findAll("all");

    // Each entry is that tenant's own month-scoped analytics (same
    // figures the admin page shows), so a super-admin aggregate built
    // on top of this list sums like-for-like months.
    const analytics = await Promise.all(
      tenants.map(async (tenant) => {
        const tid = tenant.id;
        return this.getTenantAnalytics(tid).catch(() => ({
          tenantId: tid,
          name: tenant.name || tid,
          students: 0,
          staff: 0,
          revenue: 0,
        }));
      })
    );

    return analytics;
  }
}
