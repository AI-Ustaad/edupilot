"use client";
import React, { useState, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  Users, Briefcase, DollarSign, Activity, CalendarDays,
  CreditCard, Clock, AlertTriangle, TrendingUp, Loader2, History,
} from "lucide-react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";

// 🚀 Layered Architecture Hooks
import { useDashboardMetrics, useRiskStudents } from "@/hooks/useDashboard";
import { computeTodayAttendancePercent } from "@/lib/aggregations/shared-metrics";
import { currentMonthLabel } from "@/lib/utils/billingMonth";
import { useAuditLogs } from "@/hooks/useAdmin";
import { formatAuditAction, formatActivityTime } from "@/lib/activity/recentActivity";

// Dashboard motion (muse/dashboard-motion): reference-reel-style live filters,
// count-up figures, 3D charts and the shared colourful stat card —
// presentation only, on EduPilot's own tokens. No figure is recomputed
// here; filters only re-slice the fetched payload.
import StatCard from "@/components/dashboard/StatCard";
import CountUp from "@/components/dashboard/CountUp";
import DashboardFilters from "@/components/dashboard/DashboardFilters";
import FeeBar3D from "@/components/dashboard/FeeBar3D";
import {
  applyDashboardFilter,
  DASH_CHART_COLORS,
  DEFAULT_DASHBOARD_FILTER,
} from "@/lib/dashboard/dashboardMotion";

const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.5 } },
};
const staggerContainer = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

function DashboardContent() {
  const searchParams = useSearchParams();
  const [showUnauthorizedAlert, setShowUnauthorizedAlert] = useState(
    () => searchParams.get("error") === "unauthorized"
  );

  // 1. Fetch Live Dashboard Data
  const { data, isLoading, error } = useDashboardMetrics();
  
  // 2. Fetch Live Risk Students
  const { data: riskStudents = [] } = useRiskStudents();

  // M2 — Recent Activity feed (latest audit-log events, newest first).
  // GET /api/v1/audit requires audit.view; users without it get an error
  // and the section is hidden rather than showing a misleading empty state.
  const { data: auditLogs = [], isError: auditError } = useAuditLogs();
  const recentActivity = (auditLogs as any[]).slice(0, 8);

  // Dashboard motion — live filters (client-side only, no refetch).
  // The KPI row stays school-wide; the filter scopes the Fee Collection
  // card + Student Distribution pie and re-slices the attendance trend.
  const [classFilter, setClassFilter] = useState(DEFAULT_DASHBOARD_FILTER.className);
  const [trendDays, setTrendDays] = useState(DEFAULT_DASHBOARD_FILTER.trendDays);

  // Option A (Honest Semantics): plot ONLY marked days. Unmarked days
  // (totalMarked === 0) are "no data", NEVER 0% attendance. These memos
  // live ABOVE the early returns: hooks must run on every render, and the
  // view memo below cannot sit after `if (isLoading) return ...`.
  const attendanceTrend = useMemo(() => {
    if (!data) return [];
    const rawTrend = data.markedTrendSeries || data.attendanceTrend || [];
    return (rawTrend as any[]).filter((t: any) =>
      (t.isMarked === true || t.marked === true || t.totalMarked > 0) && t.percent !== null && t.percentage !== null
    );
  }, [data]);
  const attendanceStats = useMemo(() => {
    if (!data) return { avg: 0, highest: 0, lowest: 0, markedDaysCount: 0 };
    return data.attendanceStats || { avg: 0, highest: 0, lowest: 0, markedDaysCount: attendanceTrend.length };
  }, [data, attendanceTrend]);

  // Live filtered view — pure re-slice of the fetched payload (see
  // lib/dashboard/dashboardMotion.ts). Default filter returns these exact
  // figures; a class filter shows that class's own rows, which sum to the
  // filtered headline by construction. Nothing is refetched or recomputed
  // from raw records. While loading, the empty payload yields an all-zero
  // view that is replaced the moment data arrives.
  const view = useMemo(
    () =>
      applyDashboardFilter(
        { ...data, attendanceTrend, attendanceStats },
        { className: classFilter, trendDays }
      ),
    [data, attendanceTrend, attendanceStats, classFilter, trendDays]
  );
  const filterClasses = useMemo(
    () => ((data as any)?.classFeeSummary || []).map((c: any) => c.class as string),
    [data]
  );

  if (isLoading) {
    return (
      <div className="flex h-[70vh] items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={40} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-8 text-center text-red-500">
        <AlertTriangle className="mx-auto mb-2" size={32} />
        <p className="font-bold">Dashboard data لوڈ نہیں ہوا۔ براہ کرم دوبارہ لاگ ان کریں۔</p>
      </div>
    );
  }

  // Safe Data Extraction — N17: Late counts as attended, and the percentage
  // is computed over ALL enrolled students: (present + late) / totalStudents.
  // Unmarked pupils count in the denominator, so 15P/0A/0L/35U of 50 is 30%,
  // never 100%. The marked count is shown alongside in the subtitle.
  const presentCount = data.todayAttendance?.present || 0;
  const lateCount = data.todayAttendance?.late || 0;
  const absentCount = data.todayAttendance?.absent || 0;
  const totalMarked = presentCount + lateCount + absentCount;
  const totalStudents = data.students || data.todayAttendance?.totalStudents || 0;
  const unmarkedCount = data.todayAttendance?.unmarked !== undefined 
    ? data.todayAttendance.unmarked 
    : Math.max(0, totalStudents - totalMarked);
  const attendancePercent = computeTodayAttendancePercent(presentCount, lateCount, totalStudents).toString();
  const todayDateStr = data.todayAttendance?.date ? data.todayAttendance.date.slice(5) : new Date().toISOString().slice(5, 10);
  const todayDisplayPercent = `${attendancePercent}%`;
  const todayMarkedLabel = totalStudents > 0 ? ` • ${totalMarked}/${totalStudents} marked` : "";
  
  const studentStatus = data.studentStatusBreakdown || { active: 0, graduated: 0, transferred: 0, suspended: 0, archived: 0 };
  const staffAnalytics = data.staffAnalytics || { total: 0, active: 0, terminated: 0, resigned: 0, onLeave: 0, byDepartment: {}, byCategory: {} };

  return (
    <motion.div initial="hidden" animate="visible" variants={staggerContainer} className="space-y-8">
      <motion.div variants={fadeInUp} className="flex flex-wrap justify-between items-center gap-x-4 gap-y-3">
        <div>
          <h1 className="text-4xl font-black ep-gradient-text">Command Center</h1>
          <p className="text-gray-500 mt-1">Welcome back! Here is what is happening today.</p>
        </div>
        <div className="hidden md:flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded-lg font-bold text-sm">
          <CalendarDays size={16} />
          {new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
        </div>
      </motion.div>

      {showUnauthorizedAlert && (
        <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-amber-600 shrink-0" size={20} />
            <p className="text-sm font-bold text-amber-900">
              Access Denied: This section is for platform administrators only.
            </p>
          </div>
          <button
            onClick={() => setShowUnauthorizedAlert(false)}
            className="text-amber-700 hover:text-amber-900 font-bold text-sm px-2 py-1 rounded-lg hover:bg-amber-100 transition"
          >
            ✕
          </button>
        </div>
      )}

      <motion.div variants={fadeInUp}>
        <DashboardFilters
          classes={filterClasses}
          className={classFilter}
          onClassChange={setClassFilter}
          trendDays={trendDays}
          onTrendDaysChange={setTrendDays}
        />
      </motion.div>

      <motion.div variants={staggerContainer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard title="Total Students" value={<CountUp value={data.students || 0} format="int" className="dash-count-up" />} icon={<Users size={24} />} tone="blue" />
        <StatCard title="Total Staff" value={<CountUp value={data.staff || 0} format="int" className="dash-count-up" />} icon={<Briefcase size={24} />} tone="purple" />
        <StatCard title="Revenue (Month)" value={<CountUp value={data.revenue || 0} format="currency" className="dash-count-up ep-money" />} icon={<DollarSign size={24} />} tone="green" />
        <StatCard title="Today Attendance" value={<CountUp value={Number(attendancePercent)} format="percent" className="dash-count-up" />} subtitle={`${data.todayAttendance?.date || new Date().toISOString().slice(0, 10)} • ${presentCount}P / ${absentCount}A / ${lateCount}L / ${unmarkedCount}U${todayMarkedLabel}`} icon={<Activity size={24} />} tone="cyan" />
      </motion.div>

      {riskStudents.length > 0 && (
        <motion.div variants={fadeInUp} className="bg-gradient-to-br from-red-50 to-orange-50 border border-red-100 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-red-800 mb-4 flex items-center gap-2">
            <AlertTriangle className="text-red-600" /> Students At Risk ({riskStudents.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {riskStudents.slice(0, 6).map((student: any) => (
              <div key={student.id} className="bg-white border border-red-100 rounded-xl p-4 shadow-sm">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-gray-900">{student.fullName || student.name}</p>
                    <p className="text-xs text-gray-500">{student.classGrade} {student.section}</p>
                  </div>
                  <span className="text-xs bg-red-100 text-red-800 px-2 py-1 rounded-full font-bold">
                    {student.riskReason || "At Risk"}
                  </span>
                </div>
                <div className="flex gap-4 mt-3 text-xs">
                  <div><p className="text-gray-400">Attendance</p><p className="font-bold text-red-600">{student.attendance || 0}%</p></div>
                  <div><p className="text-gray-400">Marks</p><p className="font-bold text-orange-600">{student.marks || 0}%</p></div>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <motion.div variants={fadeInUp} className="dash-chart-card bg-white border border-gray-100 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900">
                <TrendingUp size={20} className="text-blue-600" /> Weekly Attendance Trend
              </h3>
              <p className="text-xs text-gray-500 mt-0.5 font-medium">
                Avg: <CountUp value={view.attendanceStats.avg} format="percent" duration={600} className="dash-count-up" /> • Today ({todayDateStr}): {todayDisplayPercent}
                {trendDays > 0 ? ` • Last ${trendDays} days` : ""}
              </p>
            </div>
          </div>
          {view.attendanceTrend.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center text-gray-500 py-8">
              <CalendarDays size={28} className="mb-2 text-blue-500" />
              <p className="text-sm font-semibold">No attendance recorded in the last 7 days</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart key={`trend-${trendDays}`} data={view.attendanceTrend}>
                <defs>
                  <linearGradient id="colorPercent" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="day" stroke="#9ca3af" fontSize={12} />
                <YAxis domain={[0, 100]} stroke="#9ca3af" fontSize={12} />
                <Tooltip 
                  formatter={(val: any) => [`${val}%`, "Attendance"]}
                  contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: "12px" }} 
                />
                <Area 
                  type="monotone" 
                  dataKey="percent" 
                  stroke="#3b82f6" 
                  strokeWidth={3} 
                  fillOpacity={1} 
                  fill="url(#colorPercent)" 
                  dot={{ r: 5, fill: "#3b82f6", strokeWidth: 2, stroke: "#ffffff" }}
                  activeDot={{ r: 7 }}
                  animationDuration={700}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
          <div className={`grid grid-cols-3 gap-4 text-center ${view.attendanceTrend.length === 0 ? "mt-1 border-t border-gray-100 pt-3" : "mt-4"}`}>
            <div><p className="text-gray-500 text-xs">Average</p><p className="text-xl font-black text-gray-900 dash-count-up"><CountUp value={view.attendanceStats.avg} format="percent" duration={600} /></p></div>
            <div><p className="text-gray-500 text-xs">Highest</p><p className="text-xl font-black text-green-600 dash-count-up"><CountUp value={view.attendanceStats.highest} format="percent" duration={600} /></p></div>
            <div><p className="text-gray-500 text-xs">Lowest</p><p className={`text-xl font-black dash-count-up ${view.attendanceStats.lowest >= 75 ? "text-green-600" : "text-amber-500"}`}><CountUp value={view.attendanceStats.lowest} format="percent" duration={600} /></p></div>
          </div>
        </motion.div>

        <motion.div variants={fadeInUp} className="dash-chart-card bg-white border border-gray-100 rounded-2xl p-6">
          <div className="mb-4">
            <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900">
              <CreditCard size={20} className="text-green-600" /> Fee Collection ({view.feeMonth.periodLabel || currentMonthLabel()})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {view.feeMonth.totalStudents || 50} students • <CountUp value={view.feeMonth.total} format="currency" duration={600} className="dash-count-up ep-money" /> total
              {classFilter ? ` • Showing ${classFilter} only` : ""}
            </p>
          </div>
          <div className="mb-6">
            <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1 text-sm mb-2">
              <span className="text-gray-900 font-bold whitespace-nowrap">Gross: <span className="text-blue-600 ep-money"><CountUp value={view.feeMonth.total} format="currency" duration={600} className="dash-count-up ep-money" /></span></span>
              <span className="text-gray-600 font-medium whitespace-nowrap">Collected: <span className="font-bold text-green-600 ep-money"><CountUp value={view.feeMonth.collected} format="currency" duration={600} className="dash-count-up ep-money" /></span></span>
              <span className="text-gray-500 font-medium whitespace-nowrap">Pending: <span className="font-bold text-orange-500 ep-money"><CountUp value={view.feeMonth.pending} format="currency" duration={600} className="dash-count-up ep-money" /></span></span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-3">
              <div className="bg-gradient-to-r from-green-400 to-green-600 h-3 rounded-full transition-all duration-700 ease-out" style={{ width: ((view.feeMonth.collected / (view.feeMonth.total || 1)) * 100) + "%" }} />
            </div>
          </div>
          <FeeBar3D rows={view.classFeeSummary} chartKey={`fee-${classFilter || "all"}`} />
          <h4 className="font-bold mb-3 text-gray-800 text-sm">Class-wise Collection</h4>
          <div className="space-y-3">
            {view.classFeeSummary.map((c: any) => (
              <div key={c.class}>
                <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-sm mb-1">
                  <span className="text-gray-700 font-medium shrink-0">{c.class}</span>
                  <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-gray-500 text-xs">
                    <span className="whitespace-nowrap">Collected: <span className="font-bold text-green-600 ep-money">Rs {(c.collected || 0).toLocaleString()}</span></span>
                    <span aria-hidden="true">|</span>
                    <span className="whitespace-nowrap">Pending: <span className="font-bold text-orange-500 ep-money">Rs {(c.pending || 0).toLocaleString()}</span></span>
                    <span aria-hidden="true">|</span>
                    <span className="whitespace-nowrap">Total: <span className="font-bold text-blue-600 ep-money">Rs {(c.total || ((c.collected || 0) + (c.pending || 0))).toLocaleString()}</span></span>
                  </span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2">
                  <div className="bg-blue-500 h-2 rounded-full transition-all duration-700 ease-out" style={{ width: ((c.collected / (c.total || 1)) * 100) + "%" }} />
                </div>
              </div>
            ))}
            {view.classFeeSummary.length === 0 && <p className="text-gray-400 text-sm text-center py-4">No fee data for this month yet.</p>}
          </div>
        </motion.div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <motion.div variants={fadeInUp} className="dash-chart-card bg-white border border-gray-100 rounded-2xl p-6">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <Users size={20} className="text-purple-600" /> Student Distribution
            {classFilter ? <span className="text-xs font-medium text-gray-500">• {classFilter} only</span> : null}
          </h3>
          {view.classDistribution.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-gray-400">No data available</div>
          ) : (
            <div className="flex flex-col md:flex-row items-center gap-8">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart key={`dist-${classFilter || "all"}`}>
                  <Pie data={view.classDistribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} innerRadius={50} paddingAngle={2} animationDuration={700} animationEasing="ease-out">
                    {view.classDistribution.map((_, idx) => (
                      <Cell key={idx} fill={DASH_CHART_COLORS[idx % DASH_CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-col gap-2 w-full">
                {view.classDistribution.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: DASH_CHART_COLORS[idx % DASH_CHART_COLORS.length] }} />
                      <span className="text-sm text-gray-700 font-medium">{item.name}</span>
                    </div>
                    <span className="text-sm font-bold text-gray-900">{item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </motion.div>

        {/* Student Status Breakdown */}
        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <Activity size={20} className="text-blue-600" /> Student Status
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <StatusCard label="Active" value={studentStatus.active} color="green" />
            <StatusCard label="Graduated" value={studentStatus.graduated} color="blue" />
            <StatusCard label="Transferred" value={studentStatus.transferred} color="gray" />
            <StatusCard label="Suspended" value={studentStatus.suspended} color="red" />
            <StatusCard label="Archived" value={studentStatus.archived} color="yellow" />
            <StatusCard label="Total" value={data.students || 0} color="purple" />
          </div>
        </motion.div>
      </div>

      {/* Staff Overview Section */}
      <div className="grid lg:grid-cols-2 gap-6">
        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <Briefcase size={20} className="text-purple-600" /> Staff Overview
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <StatusCard label="Active" value={staffAnalytics.active} color="green" />
            <StatusCard label="On Leave" value={staffAnalytics.onLeave} color="blue" />
            <StatusCard label="Terminated" value={staffAnalytics.terminated} color="red" />
            <StatusCard label="Resigned" value={staffAnalytics.resigned} color="yellow" />
          </div>
        </motion.div>

        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <Users size={20} className="text-purple-600" /> Staff by Department
          </h3>
          {Object.keys(staffAnalytics.byDepartment).length === 0 ? (
            <div className="h-40 flex items-center justify-center text-gray-400">No department data</div>
          ) : (
            <div className="space-y-3">
              {Object.entries(staffAnalytics.byDepartment).map(([dept, count]) => (
                <div key={dept}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-gray-700 font-medium">{dept}</span>
                    <span className="text-gray-500 font-bold">{count as number}</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2">
                    <div className="bg-purple-500 h-2 rounded-full" style={{ width: `${Math.min(100, ((count as number) / (staffAnalytics.total || 1)) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </div>

      {/* M2 — Recent Activity */}
      {!auditError && (
        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <History size={20} className="text-blue-600" /> Recent Activity
          </h3>
          {recentActivity.length === 0 ? (
            <div className="py-8 text-center text-gray-400">
              <History size={28} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">No recent activity yet.</p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {recentActivity.map((log: any, idx: number) => (
                <li key={log.id || idx} className="py-3 flex items-start justify-between gap-4 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900">
                      {formatAuditAction(log.action)}
                      {log.entityType ? <span className="font-medium text-gray-500"> • {log.entityType}</span> : null}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">
                      {log.userName || log.userEmail || "System"}
                      {log.entityId ? <span className="font-mono text-gray-400"> • {String(log.entityId).slice(0, 8)}</span> : null}
                    </p>
                  </div>
                  <span className="text-xs text-gray-400 whitespace-nowrap">{formatActivityTime(log.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}

function StatusCard({ label, value, color }: { label: string; value: number; color: string }) {
  const colorMap: Record<string, string> = {
    green: "bg-green-50 text-green-700 border-green-100",
    blue: "bg-blue-50 text-blue-700 border-blue-100",
    gray: "bg-gray-50 text-gray-700 border-gray-100",
    red: "bg-red-50 text-red-700 border-red-100",
    yellow: "bg-yellow-50 text-yellow-700 border-yellow-100",
    purple: "bg-purple-50 text-purple-700 border-purple-100",
  };
  return (
    <div className={`rounded-xl p-3 border text-center ${colorMap[color] || colorMap.gray}`}>
      <p className="text-2xl font-black">{value}</p>
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="flex h-[70vh] items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={40} /></div>}>
      <DashboardContent />
    </Suspense>
  );
}
