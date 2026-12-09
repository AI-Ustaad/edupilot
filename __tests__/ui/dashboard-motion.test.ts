/**
 * __tests__/ui/dashboard-motion.test.ts
 *
 * Dashboard motion workstream (muse/dashboard-motion): Aviro-style motion
 * on EduPilot's own tokens — count-up figures, live filters, 3D charts.
 *
 * HARD CONSTRAINT under test: dashboard figures stay EXACT. The default
 * ("All classes" / all marked days) filter must return the payload's
 * figures unchanged, and a class filter must return that class's own rows,
 * which sum to the filtered headline. Formatting must match what the pages
 * render today ("Rs 5,000", "30%", "49").
 *
 * Pure-logic tests run in the repo's node Jest environment; the components
 * (CountUp / StatCard / DashboardFilters / FeeBar3D) are thin drivers over
 * these helpers, and their wiring is asserted by source checks below (the
 * same pattern as __tests__/ui/leave-requests-heading-b26.test.ts).
 */
import { readFileSync } from "fs";
import { join } from "path";
import {
  easeOutCubic,
  countUpValueAt,
  formatCountUp,
  applyDashboardFilter,
  computeTrendStats,
  DASH_CHART_COLORS,
  DASH_PRIMARY,
  DASH_SECONDARY,
  type DashboardMetricsView,
} from "@/lib/dashboard/dashboardMotion";

/** Fixture shaped like the live dashboard payload (Dec 2026 shape):
 *  49 students, fee month collected 5,000 / pending 240,000 / total 245,000,
 *  two class rows that sum to the headline, 3 marked trend days. */
function fixturePayload(): {
  feeMonth: DashboardMetricsView["feeMonth"];
  classFeeSummary: DashboardMetricsView["classFeeSummary"];
  classDistribution: DashboardMetricsView["classDistribution"];
  attendanceTrend: DashboardMetricsView["attendanceTrend"];
  attendanceStats: DashboardMetricsView["attendanceStats"];
} {
  return {
    feeMonth: { collected: 5000, pending: 240000, total: 245000, periodLabel: "December 2026", totalStudents: 49 },
    classFeeSummary: [
      { class: "Class 1-A", collected: 5000, pending: 120000, total: 125000 },
      { class: "Class 2-A", collected: 0, pending: 120000, total: 120000 },
    ],
    classDistribution: [
      { name: "Class 1-A - Section A", value: 25 },
      { name: "Class 2-A - Section A", value: 24 },
    ],
    attendanceTrend: [
      { day: "12-01", percent: 29, percentage: 29 },
      { day: "12-02", percent: 30, percentage: 30 },
      { day: "12-03", percent: 31, percentage: 31 },
    ],
    attendanceStats: { avg: 30, highest: 31, lowest: 29, markedDaysCount: 3 },
  };
}

describe("count-up interpolation", () => {
  it("easeOutCubic is 0 at 0, 1 at 1, and monotonic in between", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5); // ease-out: ahead of linear
    expect(easeOutCubic(0.5)).toBeLessThan(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });

  it("countUpValueAt lands EXACTLY on the target at progress 1 (never 4,999.99)", () => {
    expect(countUpValueAt(0, 5000, 1)).toBe(5000);
    expect(countUpValueAt(0, 240000, 1)).toBe(240000);
    expect(countUpValueAt(0, 100, 1)).toBe(100);
    expect(countUpValueAt(0, 5000, 0)).toBe(0);
    // From a previous value (filter change) also lands exactly.
    expect(countUpValueAt(125000, 245000, 1)).toBe(245000);
  });

  it("countUpValueAt frames are whole numbers and monotonic", () => {
    const frames = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99].map((p) => countUpValueAt(0, 245000, p));
    for (const f of frames) expect(Number.isInteger(f)).toBe(true);
    for (let i = 1; i < frames.length; i++) expect(frames[i]).toBeGreaterThanOrEqual(frames[i - 1]);
    expect(frames[frames.length - 1]).toBeLessThanOrEqual(245000);
  });
});

describe("figure formatting matches what the pages render today", () => {
  it("currency matches the dashboard KPI: 'Rs 5,000'", () => {
    expect(formatCountUp(5000, "currency")).toBe("Rs 5,000");
    expect(formatCountUp(240000, "currency")).toBe("Rs 240,000");
    expect(formatCountUp(245000, "currency")).toBe("Rs 245,000");
    expect(formatCountUp(0, "currency")).toBe("Rs 0");
  });

  it("percent and int match the attendance / student KPIs", () => {
    expect(formatCountUp(30, "percent")).toBe("30%");
    expect(formatCountUp(0, "percent")).toBe("0%");
    expect(formatCountUp(49, "int")).toBe("49");
    expect(formatCountUp(1234, "int")).toBe("1,234");
  });

  it("non-finite / missing values render as zero, never NaN", () => {
    expect(formatCountUp(NaN as unknown as number, "currency")).toBe("Rs 0");
    expect(formatCountUp(undefined as unknown as number, "percent")).toBe("0%");
  });
});

describe("applyDashboardFilter — totals unchanged", () => {
  it("default filter returns the payload figures unchanged (the totals-unchanged guarantee)", () => {
    const payload = fixturePayload();
    const view = applyDashboardFilter(payload, { className: "", trendDays: 0 });
    expect(view.feeMonth).toEqual(payload.feeMonth);
    expect(view.classFeeSummary).toEqual(payload.classFeeSummary);
    expect(view.classDistribution).toEqual(payload.classDistribution);
    expect(view.attendanceTrend).toEqual(payload.attendanceTrend);
    expect(view.attendanceStats).toEqual(payload.attendanceStats);
  });

  it("class filter returns exactly that class's row, and the row sums to the filtered headline", () => {
    const payload = fixturePayload();
    const view = applyDashboardFilter(payload, { className: "Class 1-A", trendDays: 0 });
    expect(view.classFeeSummary).toEqual([
      { class: "Class 1-A", collected: 5000, pending: 120000, total: 125000 },
    ]);
    // Headline IS the class row (collected + pending === total).
    expect(view.feeMonth.collected).toBe(5000);
    expect(view.feeMonth.pending).toBe(120000);
    expect(view.feeMonth.total).toBe(125000);
    expect(view.feeMonth.collected + view.feeMonth.pending).toBe(view.feeMonth.total);
    // Month label never changes under a class filter.
    expect(view.feeMonth.periodLabel).toBe("December 2026");
    // Headcount scopes to the class (25 of 49).
    expect(view.feeMonth.totalStudents).toBe(25);
    // Distribution scopes to the class's sections only.
    expect(view.classDistribution).toEqual([{ name: "Class 1-A - Section A", value: 25 }]);
  });

  it("class rows always sum to the headline — unfiltered and filtered", () => {
    const payload = fixturePayload();
    for (const filter of [{ className: "", trendDays: 0 }, { className: "Class 2-A", trendDays: 0 }]) {
      const view = applyDashboardFilter(payload, filter);
      const sum = view.classFeeSummary.reduce(
        (acc, row) => ({ collected: acc.collected + row.collected, pending: acc.pending + row.pending, total: acc.total + row.total }),
        { collected: 0, pending: 0, total: 0 }
      );
      expect(sum.collected).toBe(view.feeMonth.collected);
      expect(sum.pending).toBe(view.feeMonth.pending);
      expect(sum.total).toBe(view.feeMonth.total);
    }
  });

  it("unknown class falls back to the full view, never an empty page", () => {
    const payload = fixturePayload();
    const view = applyDashboardFilter(payload, { className: "Class 9-Z", trendDays: 0 });
    expect(view.feeMonth).toEqual(payload.feeMonth);
    expect(view.classFeeSummary).toEqual(payload.classFeeSummary);
  });

  it("trend range slices to the last N marked days and recomputes stats from the visible slice", () => {
    const payload = fixturePayload();
    const view = applyDashboardFilter(payload, { className: "", trendDays: 2 });
    expect(view.attendanceTrend.map((p) => p.day)).toEqual(["12-02", "12-03"]);
    // Same semantics as computeAttendanceTrend: rounded mean / max / min.
    expect(view.attendanceStats).toEqual({ avg: 31, highest: 31, lowest: 30, markedDaysCount: 2 });
    // Fee figures are untouched by a trend filter.
    expect(view.feeMonth).toEqual(payload.feeMonth);
  });

  it("trendDays larger than the series leaves the trend untouched", () => {
    const payload = fixturePayload();
    const view = applyDashboardFilter(payload, { className: "", trendDays: 7 });
    expect(view.attendanceTrend).toEqual(payload.attendanceTrend);
    expect(view.attendanceStats).toEqual(payload.attendanceStats);
  });

  it("computeTrendStats mirrors computeAttendanceTrend semantics (rounded mean, max/min, count)", () => {
    expect(computeTrendStats(fixturePayload().attendanceTrend)).toEqual({
      avg: 30,
      highest: 31,
      lowest: 29,
      markedDaysCount: 3,
    });
    expect(computeTrendStats([])).toEqual({ avg: 0, highest: 0, lowest: 0, markedDaysCount: 0 });
  });
});

describe("EduPilot tokens (not Aviro's)", () => {
  it("uses the whitelabel defaults primary #3b82f6 / secondary #10b981", () => {
    expect(DASH_PRIMARY).toBe("#3b82f6");
    expect(DASH_SECONDARY).toBe("#10b981");
    expect(DASH_CHART_COLORS[0]).toBe("#3b82f6");
    expect(DASH_CHART_COLORS[1]).toBe("#10b981");
  });

  it("no Aviro brand, persona, flight data or Aviro palette anywhere in the workstream files", () => {
    const files = [
      "lib/dashboard/dashboardMotion.ts",
      "components/dashboard/CountUp.tsx",
      "components/dashboard/StatCard.tsx",
      "components/dashboard/DashboardFilters.tsx",
      "components/dashboard/FeeBar3D.tsx",
      "app/(protected)/dashboard/page.tsx",
    ];
    const banned = ["Aviro", "Leila Haddad", "Brass", "Harbour", "LHR", "BOM", "d5a42c", "405b53"];
    for (const f of files) {
      const src = readFileSync(join(process.cwd(), f), "utf-8");
      for (const term of banned) expect(src).not.toContain(term);
    }
  });
});

describe("dashboard motion wiring", () => {
  const dashboardSrc = readFileSync(join(process.cwd(), "app/(protected)/dashboard/page.tsx"), "utf-8");
  const feesSrc = readFileSync(join(process.cwd(), "app/(protected)/fees/page.tsx"), "utf-8");
  const globalsCss = readFileSync(join(process.cwd(), "app/globals.css"), "utf-8");
  const brandingSrc = readFileSync(join(process.cwd(), "components/ClientBranding.tsx"), "utf-8");

  it("dashboard uses CountUp for its KPI figures and the shared StatCard", () => {
    expect(dashboardSrc).toContain('import StatCard from "@/components/dashboard/StatCard"');
    expect(dashboardSrc).toContain('import CountUp from "@/components/dashboard/CountUp"');
    expect(dashboardSrc).toContain("<StatCard");
    expect(dashboardSrc).toContain('<CountUp value={data.students');
    expect(dashboardSrc).toContain('<CountUp value={data.revenue');
    expect(dashboardSrc).toContain('format="currency"');
    expect(dashboardSrc).toContain('format="percent"');
    // The old per-page KpiCard is gone — one shared card everywhere.
    expect(dashboardSrc).not.toContain("function KpiCard");
  });

  it("dashboard wires the live filter bar and the 3D fee chart", () => {
    expect(dashboardSrc).toContain('import DashboardFilters from "@/components/dashboard/DashboardFilters"');
    expect(dashboardSrc).toContain('import FeeBar3D from "@/components/dashboard/FeeBar3D"');
    expect(dashboardSrc).toContain("<DashboardFilters");
    expect(dashboardSrc).toContain("<FeeBar3D");
    expect(dashboardSrc).toContain("applyDashboardFilter(");
    // Filter changes re-animate the charts in place (keyed re-mount).
    expect(dashboardSrc).toContain('key={`trend-${trendDays}`}');
    expect(dashboardSrc).toContain('key={`dist-${classFilter');
    expect(dashboardSrc).toContain('chartKey={`fee-${classFilter');
  });

  it("fees page uses the same shared StatCard + CountUp for its summary cards", () => {
    expect(feesSrc).toContain('import StatCard from "@/components/dashboard/StatCard"');
    expect(feesSrc).toContain('import CountUp from "@/components/dashboard/CountUp"');
    expect(feesSrc).toContain("<StatCard");
    expect(feesSrc).toContain("feeSummary.totalCollected");
    expect(feesSrc).toContain("feeSummary.totalPending");
    expect(feesSrc).toContain("feeSummary.totalRecords");
  });

  it("globals.css defines the dashboard token variables on EduPilot tokens", () => {
    expect(globalsCss).toContain("--dash-primary: var(--brand-primary, #3b82f6)");
    expect(globalsCss).toContain("--dash-secondary: var(--brand-secondary, #10b981)");
    expect(globalsCss).toContain("--dash-shadow-stat");
    expect(globalsCss).toContain(".dash-chart-card");
    expect(globalsCss).toContain("prefers-reduced-motion");
  });

  it("ClientBranding sets --brand-secondary from whitelabel, not just --brand-primary", () => {
    expect(brandingSrc).toContain('setProperty("--brand-secondary"');
    expect(brandingSrc).toContain("secondaryColor");
  });

  it("no new heavy dependency was added for this workstream", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf-8"));
    expect(pkg.dependencies.recharts).toBeDefined(); // already in the repo
    expect(pkg.dependencies["framer-motion"]).toBeDefined(); // already in the repo
    expect(pkg.dependencies["three"]).toBeUndefined();
    expect(pkg.dependencies["@react-three/fiber"]).toBeUndefined();
  });
});
