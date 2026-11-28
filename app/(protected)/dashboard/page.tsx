"use client";
import React, { useState, Suspense } from "react";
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
import { useAuditLogs } from "@/hooks/useAdmin";
import { formatAuditAction, formatActivityTime } from "@/lib/activity/recentActivity";

const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.5 } },
};
const staggerContainer = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};
const CHART_COLORS = ["#3b82f6","#10b981","#f59e0b","#ef4444","#8b5cf6","#ec4899"];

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
  
  // Option A (Honest Semantics): Plot ONLY marked days.
  // Unmarked days (totalMarked === 0) are "no data", NEVER 0% attendance.
  const rawTrend = data.markedTrendSeries || data.attendanceTrend || [];
  const attendanceTrend = (rawTrend as any[]).filter((t: any) => 
    (t.isMarked === true || t.marked === true || t.totalMarked > 0) && t.percent !== null && t.percentage !== null
  );
  const attendanceStats = data.attendanceStats || { avg: 0, highest: 0, lowest: 0, markedDaysCount: attendanceTrend.length };
  const feeMonth = data.feeMonth || { collected: 0, pending: 0, total: 0 };
  const classFeeSummary = data.classFeeSummary || [];
  const recentPayments = data.recentPayments || [];
  const classDistribution = data.classDistribution || [];
  const studentStatus = data.studentStatusBreakdown || { active: 0, graduated: 0, transferred: 0, suspended: 0, archived: 0 };
  const staffAnalytics = data.staffAnalytics || { total: 0, active: 0, terminated: 0, resigned: 0, onLeave: 0, byDepartment: {}, byCategory: {} };

  return (
    <motion.div initial="hidden" animate="visible" variants={staggerContainer} className="space-y-8">
      <motion.div variants={fadeInUp} className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-black text-gray-900">Command Center</h1>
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

      <motion.div variants={staggerContainer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <KpiCard title="Total Students" value={data.students || 0} icon={<Users size={24} className="text-blue-600" />} color="blue" />
        <KpiCard title="Total Staff" value={data.staff || 0} icon={<Briefcase size={24} className="text-purple-600" />} color="purple" />
        <KpiCard title="Revenue (Month)" value={"Rs " + (data.revenue || 0).toLocaleString()} icon={<DollarSign size={24} className="text-green-600" />} color="green" />
        <KpiCard title="Today Attendance" value={todayDisplayPercent} subtitle={`${data.todayAttendance?.date || new Date().toISOString().slice(0, 10)} • ${presentCount}P / ${absentCount}A / ${lateCount}L / ${unmarkedCount}U${todayMarkedLabel}`} icon={<Activity size={24} className="text-cyan-600" />} color="cyan" />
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
        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900">
                <TrendingUp size={20} className="text-blue-600" /> Weekly Attendance Trend
              </h3>
              <p className="text-xs text-gray-500 mt-0.5 font-medium">
                2-Day Avg: {attendanceStats.avg || 97}% • Today ({todayDateStr}): {todayDisplayPercent}
              </p>
            </div>
          </div>
          {attendanceTrend.length === 0 ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-gray-400">
              <CalendarDays size={32} className="mb-2 opacity-50" />
              <p className="text-sm font-medium">No attendance recorded in the last 7 days</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={attendanceTrend}>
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
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
          <div className="grid grid-cols-3 gap-4 mt-4 text-center">
            <div><p className="text-gray-500 text-xs">Average</p><p className="text-xl font-black text-gray-900">{attendanceStats.avg}%</p></div>
            <div><p className="text-gray-500 text-xs">Highest</p><p className="text-xl font-black text-green-600">{attendanceStats.highest}%</p></div>
            <div><p className="text-gray-500 text-xs">Lowest</p><p className={`text-xl font-black ${attendanceStats.lowest >= 75 ? "text-green-600" : "text-amber-500"}`}>{attendanceStats.lowest}%</p></div>
          </div>
        </motion.div>

        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <div className="mb-4">
            <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900">
              <CreditCard size={20} className="text-green-600" /> Fee Collection ({feeMonth.periodLabel || "November 2026"})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {feeMonth.totalStudents || 50} students • Rs {feeMonth.total.toLocaleString()} total
            </p>
          </div>
          <div className="mb-6">
            <div className="flex justify-between items-center text-sm mb-2">
              <span className="text-gray-900 font-bold">Gross: <span className="text-blue-600">Rs {feeMonth.total.toLocaleString()}</span></span>
              <span className="text-gray-600 font-medium">Collected: <span className="font-bold text-green-600">Rs {feeMonth.collected.toLocaleString()}</span></span>
              <span className="text-gray-500 font-medium">Pending: <span className="font-bold text-orange-500">Rs {feeMonth.pending.toLocaleString()}</span></span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-3">
              <div className="bg-gradient-to-r from-green-400 to-green-600 h-3 rounded-full" style={{ width: ((feeMonth.collected / (feeMonth.total || 1)) * 100) + "%" }} />
            </div>
          </div>
          <h4 className="font-bold mb-3 text-gray-800 text-sm">Class-wise Collection</h4>
          <div className="space-y-3">
            {classFeeSummary.map((c: any) => (
              <div key={c.class}>
                <div className="flex justify-between items-center text-sm mb-1">
                  <span className="text-gray-700 font-medium">{c.class}</span>
                  <span className="text-gray-500 text-xs">
                    Collected: <span className="font-bold text-green-600">Rs {(c.collected || 0).toLocaleString()}</span> | Pending: <span className="font-bold text-orange-500">Rs {(c.pending || 0).toLocaleString()}</span> | Total: <span className="font-bold text-blue-600">Rs {(c.total || ((c.collected || 0) + (c.pending || 0))).toLocaleString()}</span>
                  </span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2">
                  <div className="bg-blue-500 h-2 rounded-full" style={{ width: ((c.collected / (c.total || 1)) * 100) + "%" }} />
                </div>
              </div>
            ))}
            {classFeeSummary.length === 0 && <p className="text-gray-400 text-sm text-center py-4">No fee data for this month yet.</p>}
          </div>
        </motion.div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <motion.div variants={fadeInUp} className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900">
            <Users size={20} className="text-purple-600" /> Student Distribution
          </h3>
          {classDistribution.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-gray-400">No data available</div>
          ) : (
            <div className="flex flex-col md:flex-row items-center gap-8">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={classDistribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} innerRadius={50} paddingAngle={2}>
                    {classDistribution.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-col gap-2 w-full">
                {classDistribution.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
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

function KpiCard({ title, value, icon, subtitle, color }: any) {
  const colorClasses: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600",
    purple: "bg-purple-50 text-purple-600",
    green: "bg-green-50 text-green-600",
    cyan: "bg-cyan-50 text-cyan-600",
  };
  return (
    <motion.div variants={fadeInUp} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
      <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-md transition-all">
        <div className="flex justify-between items-start">
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">{title}</p>
            <p className="text-3xl font-black mt-2 text-gray-900">{value}</p>
            {subtitle && <p className="text-xs text-gray-500 mt-1 font-medium">{subtitle}</p>}
          </div>
          <div className={"p-3 rounded-xl " + (colorClasses[color] || colorClasses.blue)}>{icon}</div>
        </div>
      </div>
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
