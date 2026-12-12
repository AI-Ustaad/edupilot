"use client";
import React from "react";

/**
 * StatCard — the shared colourful stat card.
 *
 * Extends the Fee Management summary-card style (gradient fill, white
 * text, large translucent icon, hover lift) to the dashboard and every
 * module page that needs one, so all stat cards in the app share one
 * look instead of each page inventing its own. Presentation only: the
 * `value` node is rendered verbatim — this component never computes,
 * rounds or reformats a figure.
 *
 * Tones use EduPilot's own palette (primary #3b82f6 / secondary #10b981
 * whitelabel defaults + the amber/red/violet hues the dashboard already
 * uses). Depth comes from the layered `.dash-stat-card` shadow in
 * app/globals.css — no 3D library.
 */

export type StatCardTone = "green" | "blue" | "purple" | "cyan" | "orange" | "red";

const TONE_GRADIENTS: Record<StatCardTone, string> = {
  green: "from-green-500 to-green-600",
  blue: "from-blue-500 to-blue-600",
  purple: "from-purple-500 to-purple-600",
  cyan: "from-cyan-500 to-cyan-600",
  orange: "from-orange-500 to-orange-600",
  red: "from-red-500 to-red-600",
};

interface StatCardProps {
  title: string;
  /** Rendered verbatim (pass <CountUp> for an animated figure). */
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StatCardTone;
  subtitle?: React.ReactNode;
  /** Extra classes for the outer card (layout only). */
  className?: string;
}

export default function StatCard({ title, value, icon, tone = "blue", subtitle, className = "" }: StatCardProps) {
  return (
    <div
      className={`dash-stat-card bg-gradient-to-br ${TONE_GRADIENTS[tone]} text-white p-6 rounded-2xl shadow-lg hover:shadow-xl hover:-translate-y-1 transition-[transform,box-shadow] duration-300 ${className}`}
    >
      <div className="relative z-[1] flex items-center justify-between">
        <div className="min-w-0">
          {/* Full-strength white (no opacity wash) so small labels keep
              contrast on the green/orange gradients. */}
          <p className="text-sm font-semibold text-white">{title}</p>
          {/* nowrap + fluid size: "Rs 5,000" never wraps or clips. */}
          <p className="text-[clamp(1.35rem,2.2vw,1.875rem)] font-black mt-2 tabular-nums leading-tight whitespace-nowrap">{value}</p>
          {subtitle ? <p className="text-xs text-white mt-1 font-semibold leading-snug">{subtitle}</p> : null}
        </div>
        {icon ? <div className="opacity-50 shrink-0 ml-3 [&_svg]:w-10 [&_svg]:h-10">{icon}</div> : null}
      </div>
    </div>
  );
}
