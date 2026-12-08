"use client";
import React from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DASH_COLLECTED, DASH_PENDING } from "@/lib/dashboard/dashboardMotion";

/**
 * FeeBar3D — pseudo-3D stacked bars for class-wise fee collection.
 *
 * Depth is drawn, not imported: each bar is an SVG extrusion — a front
 * face, a lighter top face and a darker side face (classic isometric
 * block), plus a soft drop shadow. No 3D library is added; the chart
 * library is recharts, already in the repo.
 *
 * Presentation only: bars render the classFeeSummary rows verbatim.
 * Collected + Pending stack to the class total, so bar height === the
 * class total the list below already shows. `chartKey` re-mounts the
 * chart when the dashboard filter changes, so a filter click replays
 * the grow animation in place (the list re-renders live).
 */

const DEPTH = 8;

interface Bar3DShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
}

/** One extruded bar segment: front face + top face + side face. */
function Bar3DShape({ x = 0, y = 0, width = 0, height = 0, fill = "#3b82f6" }: Bar3DShapeProps) {
  if (height <= 0 || width <= 0) return null;
  const d = DEPTH;
  const top = `${x},${y} ${x + d},${y - d} ${x + width + d},${y - d} ${x + width},${y}`;
  const side = `${x + width},${y} ${x + width + d},${y - d} ${x + width + d},${y + height - d} ${x + width},${y + height}`;
  return (
    <g>
      <polygon points={side} fill={fill} opacity={0.55} />
      <polygon points={top} fill={fill} opacity={0.85} />
      <rect x={x} y={y} width={width} height={height} rx={3} fill={fill} />
    </g>
  );
}

export interface FeeBar3DRow {
  class: string;
  collected: number;
  pending: number;
  total: number;
}

interface FeeBar3DProps {
  rows: FeeBar3DRow[];
  /** Change this (e.g. the active filter) to replay the grow animation. */
  chartKey: string;
}

export default function FeeBar3D({ rows, chartKey }: FeeBar3DProps) {
  if (!rows || rows.length === 0) return null;
  return (
    <div className="dash-chart-3d h-[240px] w-full" role="img" aria-label="Class-wise fee collection chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart key={chartKey} data={rows} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
          <defs>
            <linearGradient id="dashCollected3d" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="100%" stopColor={DASH_COLLECTED} />
            </linearGradient>
            <linearGradient id="dashPending3d" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fbbf24" />
              <stop offset="100%" stopColor={DASH_PENDING} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
          <XAxis dataKey="class" stroke="#9ca3af" fontSize={12} tickFormatter={(v: string) => v.replace("Class ", "")} />
          <YAxis stroke="#9ca3af" fontSize={12} tickFormatter={(v: number) => `Rs ${Number(v).toLocaleString("en-US")}`} width={86} />
          <Tooltip
            formatter={(val: unknown, name: unknown) => [`Rs ${Number(val).toLocaleString("en-US")}`, name === "collected" ? "Collected" : "Pending"]}
            contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: "12px" }}
          />
          <Legend formatter={(v: string) => (v === "collected" ? "Collected" : "Pending")} />
          <Bar
            dataKey="collected"
            stackId="fee"
            fill="url(#dashCollected3d)"
            shape={<Bar3DShape />}
            animationDuration={700}
            animationEasing="ease-out"
          />
          <Bar
            dataKey="pending"
            stackId="fee"
            fill="url(#dashPending3d)"
            shape={<Bar3DShape />}
            animationDuration={700}
            animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
