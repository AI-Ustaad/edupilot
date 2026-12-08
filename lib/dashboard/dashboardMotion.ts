/**
 * lib/dashboard/dashboardMotion.ts
 *
 * Pure, presentation-only helpers for the reference-reel-style dashboard motion
 * workstream (muse/dashboard-motion).
 *
 * HARD RULE — figures stay exact: every helper here only *formats* or
 * *re-slices* numbers that already came from the dashboard payload. No
 * helper recomputes a figure from raw records, rounds a money total, or
 * changes a denominator. The "All" filter returns the payload's figures
 * byte-for-byte; a class filter only shows the slice that already exists
 * inside the payload (classFeeSummary rows sum to the headline totals by
 * construction — see services/dashboard.service.ts, N26).
 *
 * Everything in this file is framework-free so it is unit-testable under
 * the repo's node-environment Jest config (see
 * __tests__/ui/dashboard-motion.test.ts).
 */

// ---------------------------------------------------------------------------
// Count-up easing + interpolation
// ---------------------------------------------------------------------------

/** Ease-out cubic: fast start, gentle landing — the reference-reel zoom feel. */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Interpolated value at `progress` (0..1) between `from` and `to`.
 * - progress <= 0 returns `from` exactly; progress >= 1 returns `to`
 *   exactly (never 4999.9999 for a Rs 5,000 target).
 * - Intermediate frames are integers (dashboard figures are whole rupees /
 *   whole percents / whole people), so the animated text never shows a
 *   fraction the real figure does not have.
 */
export function countUpValueAt(from: number, to: number, progress: number): number {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  const eased = easeOutCubic(progress);
  return Math.round(from + (to - from) * eased);
}

// ---------------------------------------------------------------------------
// Exact figure formatting (must match what the pages render today)
// ---------------------------------------------------------------------------

export type CountUpFormat = "currency" | "percent" | "int";

/**
 * Formats a dashboard figure exactly as the current pages do:
 * - currency: "Rs 5,000" (same `Rs ${n.toLocaleString()}` as the dashboard
 *   KPI and the Fee Management summary cards)
 * - percent: "30%"
 * - int: "49" (toLocaleString, so 1,234 stays 1,234)
 */
export function formatCountUp(value: number, format: CountUpFormat): string {
  const n = Number(value) || 0;
  switch (format) {
    case "currency":
      return `Rs ${n.toLocaleString("en-US")}`;
    case "percent":
      return `${n}%`;
    case "int":
    default:
      return n.toLocaleString("en-US");
  }
}

// ---------------------------------------------------------------------------
// Dashboard chart palette — EduPilot's own tokens, not the reference reel's.
// Primary #3b82f6 / secondary #10b981 are the whitelabel defaults
// (app/api/v1/settings/whitelabel/route.ts); the remaining hues match the
// palette the dashboard already uses (CHART_COLORS in the old page).
// ---------------------------------------------------------------------------

export const DASH_CHART_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899"] as const;
export const DASH_PRIMARY = "#3b82f6";
export const DASH_SECONDARY = "#10b981";
export const DASH_COLLECTED = "#10b981";
export const DASH_PENDING = "#f59e0b";

// ---------------------------------------------------------------------------
// Live dashboard filters — pure derivation from the fetched payload.
// ---------------------------------------------------------------------------

export interface DashboardClassFeeRow {
  class: string;
  collected: number;
  pending: number;
  total: number;
}

export interface DashboardFeeMonth {
  collected: number;
  pending: number;
  total: number;
  periodLabel?: string;
  totalStudents?: number;
}

export interface DashboardDistributionEntry {
  name: string;
  value: number;
}

export interface DashboardTrendPoint {
  day: string;
  percent: number;
  percentage: number;
  [key: string]: unknown;
}

export interface DashboardAttendanceStats {
  avg: number;
  highest: number;
  lowest: number;
  markedDaysCount: number;
}

export interface DashboardMetricsView {
  feeMonth: DashboardFeeMonth;
  classFeeSummary: DashboardClassFeeRow[];
  classDistribution: DashboardDistributionEntry[];
  attendanceTrend: DashboardTrendPoint[];
  attendanceStats: DashboardAttendanceStats;
}

export interface DashboardFilter {
  /** "" = all classes (the default view — figures identical to unfiltered). */
  className: string;
  /** 0 = all marked days; otherwise the last N marked days of the trend. */
  trendDays: number;
}

export const DEFAULT_DASHBOARD_FILTER: DashboardFilter = { className: "", trendDays: 0 };

/**
 * Recomputes attendance stats from a visible slice of the trend, using the
 * SAME semantics as computeAttendanceTrend in
 * lib/aggregations/shared-metrics.ts: avg is the rounded mean of the
 * percents, highest/lowest are max/min, markedDaysCount is the slice
 * length. An empty slice yields all zeros — never NaN.
 */
export function computeTrendStats(points: DashboardTrendPoint[]): DashboardAttendanceStats {
  if (!points || points.length === 0) {
    return { avg: 0, highest: 0, lowest: 0, markedDaysCount: 0 };
  }
  const percentages = points.map((p) => Number(p.percentage ?? p.percent) || 0);
  const sum = percentages.reduce((acc, p) => acc + p, 0);
  return {
    avg: Math.round(sum / percentages.length),
    highest: Math.max(...percentages),
    lowest: Math.min(...percentages),
    markedDaysCount: points.length,
  };
}

/** Class distribution entries are "Class 1-A - Section A"; match a class label exactly, or as the "Class - Section" prefix. */
function distributionEntryBelongsToClass(entryName: string, className: string): boolean {
  return entryName === className || entryName.startsWith(`${className} - `);
}

/**
 * Applies the dashboard filters to an already-fetched metrics payload.
 *
 * - className "" → the payload's figures are returned unchanged (same
 *   numbers, same rows, same order). This is the totals-unchanged
 *   guarantee: the default view cannot drift from the live figures.
 * - className "Class 1-A" → feeMonth becomes that class's row (collected /
 *   pending / total from classFeeSummary), classFeeSummary shrinks to that
 *   one row, classDistribution shrinks to that class's sections, and
 *   feeMonth.totalStudents becomes that class's headcount (the filtered
 *   distribution sum). periodLabel is kept so the month never changes.
 *   An unknown class falls back to the full view rather than an empty one.
 * - trendDays N > 0 → the attendance trend is sliced to its last N marked
 *   days and the stats are recomputed from the visible slice only.
 */
export function applyDashboardFilter(
  metrics: {
    feeMonth?: DashboardFeeMonth | null;
    classFeeSummary?: DashboardClassFeeRow[] | null;
    classDistribution?: DashboardDistributionEntry[] | null;
    attendanceTrend?: DashboardTrendPoint[] | null;
    markedTrendSeries?: DashboardTrendPoint[] | null;
    attendanceStats?: DashboardAttendanceStats | null;
  },
  filter: DashboardFilter
): DashboardMetricsView {
  const feeMonth: DashboardFeeMonth = metrics.feeMonth || { collected: 0, pending: 0, total: 0 };
  const classFeeSummary: DashboardClassFeeRow[] = metrics.classFeeSummary || [];
  const classDistribution: DashboardDistributionEntry[] = metrics.classDistribution || [];
  const rawTrend: DashboardTrendPoint[] =
    metrics.attendanceTrend || metrics.markedTrendSeries || [];
  const attendanceStats: DashboardAttendanceStats =
    metrics.attendanceStats || { avg: 0, highest: 0, lowest: 0, markedDaysCount: rawTrend.length };

  const className = (filter.className || "").trim();
  const trendDays = Number(filter.trendDays) || 0;

  // --- Class filter -------------------------------------------------------
  let viewFeeMonth = feeMonth;
  let viewClassFeeSummary = classFeeSummary;
  let viewClassDistribution = classDistribution;

  if (className) {
    const row = classFeeSummary.find((c) => c.class === className);
    if (row) {
      viewFeeMonth = {
        collected: row.collected,
        pending: row.pending,
        total: row.total,
        periodLabel: feeMonth.periodLabel,
        totalStudents: classDistribution
          .filter((d) => distributionEntryBelongsToClass(d.name, className))
          .reduce((acc, d) => acc + (Number(d.value) || 0), 0),
      };
      viewClassFeeSummary = [row];
      viewClassDistribution = classDistribution.filter((d) =>
        distributionEntryBelongsToClass(d.name, className)
      );
    }
    // Unknown class: fall through with the full view (never an empty page).
  }

  // --- Trend range filter -------------------------------------------------
  let viewTrend = rawTrend;
  let viewStats = attendanceStats;
  if (trendDays > 0 && rawTrend.length > trendDays) {
    viewTrend = rawTrend.slice(rawTrend.length - trendDays);
    viewStats = computeTrendStats(viewTrend);
  }

  return {
    feeMonth: viewFeeMonth,
    classFeeSummary: viewClassFeeSummary,
    classDistribution: viewClassDistribution,
    attendanceTrend: viewTrend,
    attendanceStats: viewStats,
  };
}
