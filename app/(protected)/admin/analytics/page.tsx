"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { Loader2 } from "lucide-react"; // 🛡️ Fix: Loader2 lucide-react سے Import ہوگا
import RequirePermission from "@/components/RequirePermission";
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";

export default function AdminAnalyticsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const [selectedMonth, setSelectedMonth] = useState("");

  const { data: analyticsData = {}, isLoading } = useQuery({
    queryKey: ["analytics", tenantId, selectedMonth],
    queryFn: async () =>
      safeObject(await apiClient.get("/analytics", selectedMonth ? { params: { month: selectedMonth } } : undefined)),
  });

  if (isLoading) return <div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  // F4: no invented fallback — the old `?? 50` / `?? 10` showed 50
  // students / 10 staff whenever the analytics fetch failed and the
  // payload came back empty. A missing figure is honestly 0.
  const totalStudents = analyticsData.totalStudents ?? analyticsData.students ?? 0;
  const totalStaff = analyticsData.totalStaff ?? analyticsData.staff ?? 0;
  const activeUsers = analyticsData.activeUsers ?? (totalStudents + totalStaff);
  // B28 follow-up — labelled, month-scoped fee figures. No fabricated
  // fallbacks: with no fee data the figures are honestly 0. The old
  // unlabelled "Total Revenue" card showed the Dashboard's latest-month
  // collected (December → Rs 0) while the trend spanned all payments.
  const feeMonth = analyticsData.feeMonth || "";
  const feeMonths: string[] = Array.isArray(analyticsData.feeMonths) ? analyticsData.feeMonths : [];
  const feesCollected = analyticsData.feesCollected ?? analyticsData.totalRevenue ?? analyticsData.revenue ?? 0;
  const feesPending = analyticsData.feesPending ?? 0;
  const feeRecords = analyticsData.feeRecords ?? 0;

  const rawTrend = analyticsData.trend || [];
  // B28 — never fabricate trend bars. An empty trend means no fee payments
  // have been collected yet; the chart renders an honest empty state below.
  const trend = Array.isArray(rawTrend) ? rawTrend : [];

  return (
    <RequirePermission permissions={["analytics.view" as any]}>
      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        <h1 className="text-2xl font-black text-gray-900">School Analytics</h1>

        {feeMonths.length > 0 && (
          <div className="flex items-center gap-3">
            <label htmlFor="analytics-month" className="text-xs font-bold text-gray-500 uppercase tracking-wider">Fee Month</label>
            <select id="analytics-month" value={selectedMonth || feeMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="border border-gray-300 bg-white rounded-xl px-3 py-2 font-medium outline-none focus:ring-2 focus:ring-blue-500">
              {feeMonths.map((m: string) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Total Students</p>
            <p className="text-3xl font-black text-gray-900 mt-2">{totalStudents}</p>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Total Staff</p>
            <p className="text-3xl font-black text-gray-900 mt-2">{totalStaff}</p>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Fees Collected{feeMonth ? ` — ${feeMonth}` : ""}</p>
            <p className="text-3xl font-black text-green-600 mt-2">Rs {feesCollected.toLocaleString()}</p>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Fees Pending{feeMonth ? ` — ${feeMonth}` : ""}</p>
            <p className="text-3xl font-black text-amber-600 mt-2">Rs {feesPending.toLocaleString()}</p>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Fee Records{feeMonth ? ` — ${feeMonth}` : ""}</p>
            <p className="text-3xl font-black text-gray-900 mt-2">{feeRecords}</p>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <p className="text-gray-500 font-bold text-xs uppercase tracking-wider">Active Users</p>
            <p className="text-3xl font-black text-purple-600 mt-2">{activeUsers}</p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <h3 className="font-bold text-gray-900 mb-6">Revenue & Enrollment Trend{feeMonth ? ` — ${feeMonth}` : ""}</h3>
          {trend.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={trend}>
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} />
                <Bar dataKey="students" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="revenue" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-gray-500 font-medium py-16 text-center">No fee payments recorded yet — the trend appears once fees are collected.</p>
          )}
        </div>
      </div>
    </RequirePermission>
  );
}
