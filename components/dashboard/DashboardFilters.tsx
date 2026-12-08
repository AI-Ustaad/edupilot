"use client";
import React from "react";

/**
 * DashboardFilters — the live filter bar for the Command Center.
 *
 * reference-reel beat: a filter click re-renders the list in place, no page reload,
 * and the count visibly drops. Both controls here are client-side only:
 * they re-slice the already-fetched dashboard payload via
 * applyDashboardFilter (lib/dashboard/dashboardMotion.ts) — no refetch,
 * no navigation, no data change. The class filter scopes the Fee
 * Collection card + Student Distribution pie; the KPI row stays
 * school-wide so its figures never change under a filter. The trend
 * range re-slices the attendance trend and recomputes its stats from the
 * visible days only.
 */

export const TREND_RANGE_OPTIONS = [
  { days: 0, label: "All marked days" },
  { days: 7, label: "Last 7 days" },
  { days: 3, label: "Last 3 days" },
] as const;

interface DashboardFiltersProps {
  /** Class labels from classFeeSummary, in the payload's order. */
  classes: string[];
  className: string;
  onClassChange: (className: string) => void;
  trendDays: number;
  onTrendDaysChange: (days: number) => void;
}

export default function DashboardFilters({
  classes,
  className,
  onClassChange,
  trendDays,
  onTrendDaysChange,
}: DashboardFiltersProps) {
  return (
    <div className="dash-filter-bar flex flex-wrap items-end gap-3 bg-white border border-gray-100 rounded-2xl px-4 py-3 shadow-sm">
      <div className="min-w-[180px]">
        <label htmlFor="dash-class-filter" className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
          Class
        </label>
        <select
          id="dash-class-filter"
          value={className}
          onChange={(e) => onClassChange(e.target.value)}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary,#3b82f6)]"
        >
          <option value="">All classes</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div>
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">Attendance trend</span>
        <div className="flex rounded-lg border border-gray-300 overflow-hidden" role="group" aria-label="Attendance trend range">
          {TREND_RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.days}
              type="button"
              onClick={() => onTrendDaysChange(opt.days)}
              aria-pressed={trendDays === opt.days}
              className={`px-3 py-2 text-sm font-bold transition ${
                trendDays === opt.days
                  ? "bg-[var(--dash-primary,#3b82f6)] text-white"
                  : "bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {className ? (
        <button
          type="button"
          onClick={() => onClassChange("")}
          className="ml-auto px-3 py-2 text-sm font-bold text-[var(--dash-primary,#3b82f6)] hover:bg-blue-50 rounded-lg transition"
        >
          ✕ Clear class filter
        </button>
      ) : null}
    </div>
  );
}
