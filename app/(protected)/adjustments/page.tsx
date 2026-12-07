"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Calendar, Loader2, AlertCircle, RefreshCw, ArrowRight, Scale } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { TableSkeleton } from "@/components/Skeletons";

// Adjustment Periods (Dec 2026): assignments are created automatically when
// a leave is approved — the absent teacher's periods go to substitutes
// (debtors first, one period per debtor per day, up to 4 in a shortage) and
// the absent teacher owes one period per covered slot, repaid by covering
// for other absent teachers later. This page is the read view + re-run.
export default function AdjustmentsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  const { data, isLoading, isError } = useQuery({
    queryKey: ["adjustments", tenantId, date],
    queryFn: async () => safeObject(await apiClient.get(`/adjustments?date=${date}`)),
  });
  const assignments: any[] = safeArray((data as any)?.assignments);
  const debts: any[] = safeArray((data as any)?.debts);

  const { data: leaves = [] } = useQuery({
    queryKey: ["leaves", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/leave")),
  });
  const approvedLeaves = (leaves as any[]).filter((l) => String(l.status || "").toLowerCase() === "approved");

  const rerunMutation = useMutation({
    mutationFn: async (leaveId: string) => apiClient.post("/adjustments/run", { leaveId, date }),
    onSuccess: async (response: any) => {
      const summary = (response as any)?.data?.data || (response as any)?.data;
      // Show the fresh assignments + debt ledger immediately, in the same
      // tick as the toast: the run response carries them for this date, so
      // the tables do not wait for the background refetch (that was the
      // stale-data bug — tables stayed empty until a manual reload).
      if (summary && Array.isArray(summary.assignments) && Array.isArray(summary.debts)) {
        queryClient.setQueryData(["adjustments", tenantId, date], {
          date,
          assignments: summary.assignments,
          debts: summary.debts,
        });
        // Safety net: a background refetch of the same data, in case the
        // response was ever stale.
        queryClient.invalidateQueries({ queryKey: ["adjustments", tenantId, date] });
      } else {
        // Older response without fresh data: wait for the refetch before
        // the toast, so the tables are already updated when it appears.
        await queryClient.refetchQueries({ queryKey: ["adjustments", tenantId, date], exact: true });
      }
      // The Re-run list itself is fetched only on page load, so a leave
      // approved while this page is open never appears in it. Refresh it
      // here too, so the whole page is current after a re-run.
      await queryClient.refetchQueries({ queryKey: ["leaves", tenantId] });
      if (summary?.error) {
        showToast(`Auto-assignment failed: ${summary.error}`, "error");
      } else {
        showToast(
          `Auto-assignment complete: ${summary?.assigned ?? 0} period(s) assigned, ${summary?.uncovered?.length ?? 0} uncovered.`,
          "success"
        );
      }
    },
    onError: () => showToast("Failed to re-run auto-assignment.", "error"),
  });

  if (isLoading) return <div className="p-8"><TableSkeleton rows={4} cols={2} /></div>;
  if (isError) return <div className="p-8 text-center text-red-500 flex flex-col items-center gap-3"><AlertCircle size={32} /> Failed to load adjustments.</div>;

  return (
    <RequirePermission permissions={[PERMISSIONS.adjustments.view]}>
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div className="border-b pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Adjustment Periods</h1>
            <p className="text-gray-500 mt-1">Who covers whom when a teacher is on leave — assigned automatically on approval.</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-bold text-gray-700">
            <Calendar size={18} className="text-blue-600" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-bold text-sm outline-none focus:border-blue-400"
            />
          </label>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b bg-gray-50">
            <h2 className="font-black text-gray-900">Adjustments on {date}</h2>
            <p className="text-xs text-gray-500">Each row is one period of an absent teacher, covered by a substitute. “Repayment” means the substitute is paying back a period they owed.</p>
          </div>
          {assignments.length === 0 ? (
            <p className="p-6 text-gray-500 text-sm">No adjustments recorded for this date.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-500 border-b">
                  <th className="px-6 py-3">Period</th>
                  <th className="px-6 py-3">Class</th>
                  <th className="px-6 py-3">Subject</th>
                  <th className="px-6 py-3">Absent teacher</th>
                  <th className="px-6 py-3">Substitute</th>
                  <th className="px-6 py-3">Type</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a: any) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-gray-50">
                    <td className="px-6 py-3 font-bold">{a.period}</td>
                    <td className="px-6 py-3">{a.classGrade} ({a.section})</td>
                    <td className="px-6 py-3">{a.subject}</td>
                    <td className="px-6 py-3">{a.absentTeacherName}</td>
                    <td className="px-6 py-3">
                      {a.status === "uncovered" ? (
                        <span className="text-red-600 font-bold">Uncovered — no free teacher</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-bold">
                          {a.absentTeacherName} <ArrowRight size={14} className="text-gray-400" /> {a.substituteTeacherName}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3">
                      {a.status === "cancelled" ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">Cancelled</span>
                      ) : a.status === "uncovered" ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-red-50 text-red-700 px-2 py-0.5 rounded border border-red-200">Uncovered</span>
                      ) : a.repaysDebt ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 px-2 py-0.5 rounded border border-amber-200">Repayment</span>
                      ) : (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-green-50 text-green-700 px-2 py-0.5 rounded border border-green-200">Coverage</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b bg-gray-50">
            <h2 className="font-black text-gray-900 flex items-center gap-2"><Scale size={18} className="text-blue-600" /> Period debt by teacher</h2>
            <p className="text-xs text-gray-500">One period owed per period covered while on leave; repaid by covering for other absent teachers, one period a day (up to 4 in a shortage).</p>
          </div>
          {debts.length === 0 ? (
            <p className="p-6 text-gray-500 text-sm">No period debt recorded yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-500 border-b">
                  <th className="px-6 py-3">Teacher</th>
                  <th className="px-6 py-3">Owed</th>
                  <th className="px-6 py-3">Repaid</th>
                  <th className="px-6 py-3">Remaining</th>
                </tr>
              </thead>
              <tbody>
                {debts.map((d: any) => (
                  <tr key={d.id} className="border-b last:border-0 hover:bg-gray-50">
                    <td className="px-6 py-3 font-bold">{d.teacherName}</td>
                    <td className="px-6 py-3">{d.owed}</td>
                    <td className="px-6 py-3">{d.repaid}</td>
                    <td className="px-6 py-3 font-black">{d.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b bg-gray-50">
            <h2 className="font-black text-gray-900">Re-run auto-assignment</h2>
            <p className="text-xs text-gray-500">For an approved leave whose periods are still uncovered (or approved before this feature shipped). Re-running is safe: already-covered periods are skipped.</p>
          </div>
          {approvedLeaves.length === 0 ? (
            <p className="p-6 text-gray-500 text-sm">No approved leaves.</p>
          ) : (
            <ul className="divide-y">
              {approvedLeaves.map((l: any) => (
                <li key={l.id} className="px-6 py-3 flex items-center justify-between gap-4">
                  <span className="text-sm">
                    <span className="font-bold">{l.teacherName || "Staff Member"}</span>
                    <span className="text-gray-500"> — {l.startDate} to {l.endDate}</span>
                  </span>
                  <button
                    onClick={() => rerunMutation.mutate(l.id)}
                    disabled={rerunMutation.isPending}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm transition disabled:opacity-50"
                  >
                    <RefreshCw size={16} className={rerunMutation.isPending ? "animate-spin" : ""} /> Re-run
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </RequirePermission>
  );
}
