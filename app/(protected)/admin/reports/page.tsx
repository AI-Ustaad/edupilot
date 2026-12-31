"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, Play, Download, Trash2, Loader2, AlertTriangle, Clock } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { TableSkeleton } from "@/components/Skeletons";
import { formatDateValue } from "@/lib/date";

// Report builder + scheduled reports + early-warning analytics (Top 10 #10).
// Saved definitions produce CSV reports on demand (Run / Download) or on a
// schedule — the daily 06:00 UTC cron emails the CSV to the recipients.
// Early-warning flags are pure arithmetic over attendance, fees and marks
// (no AI quota): attendance strictly below 75% over the last 30 days with
// at least 5 marked days, a fee overdue (due date strictly before today),
// or a marks drop strictly above 15 points between terms.

const TYPE_LABELS: Record<string, string> = {
  attendance: "Attendance",
  fees: "Fees",
  marks: "Marks",
  students: "Students",
  "early-warning": "Early Warning",
};

const RUN_STATUS_STYLES: Record<string, string> = {
  completed: "bg-green-100 text-green-800",
  partial: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800",
};

const REASON_LABELS: Record<string, string> = {
  "low-attendance": "Low attendance",
  "fee-overdue": "Fee overdue",
  "marks-drop": "Marks drop",
};

export default function ReportsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [name, setName] = useState("");
  const [type, setType] = useState("attendance");
  const [frequency, setFrequency] = useState("none");
  const [recipients, setRecipients] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [classGrade, setClassGrade] = useState("");
  const [term, setTerm] = useState("");
  const [previousTerm, setPreviousTerm] = useState("");
  const [month, setMonth] = useState("");
  const [formError, setFormError] = useState("");

  const definitionsQuery = useQuery({
    queryKey: ["report-definitions", tenantId],
    queryFn: async () => safeObject(await apiClient.get("/reports/definitions")),
  });
  const definitions: any[] = safeArray((definitionsQuery.data as any)?.definitions);

  const runsQuery = useQuery({
    queryKey: ["report-runs", tenantId],
    queryFn: async () => safeObject(await apiClient.get("/reports/runs")),
  });
  const runs: any[] = safeArray((runsQuery.data as any)?.runs);

  const warningsQuery = useQuery({
    queryKey: ["early-warning", tenantId, term, previousTerm],
    queryFn: async () =>
      safeObject(
        await apiClient.get("/reports/early-warning", {
          params: {
            ...(term ? { currentTerm: term } : {}),
            ...(previousTerm ? { previousTerm } : {}),
          },
        })
      ),
  });
  const flags: any[] = safeArray((warningsQuery.data as any)?.flags);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["report-definitions", tenantId] });
    await queryClient.invalidateQueries({ queryKey: ["report-runs", tenantId] });
  };

  const createMutation = useMutation({
    mutationFn: async () =>
      apiClient.post("/reports/definitions", {
        name: name.trim(),
        type,
        filters: {
          ...(classGrade.trim() ? { classGrade: classGrade.trim() } : {}),
          ...(term.trim() ? { term: term.trim() } : {}),
          ...(previousTerm.trim() ? { previousTerm: previousTerm.trim() } : {}),
          ...(month.trim() ? { month: month.trim() } : {}),
        },
        columns: [],
        schedule: {
          frequency,
          recipients: recipients.split(",").map((r) => r.trim()).filter(Boolean),
          enabled: frequency !== "none" && enabled,
        },
      }),
    onSuccess: async () => {
      setFormError("");
      setName("");
      setRecipients("");
      showToast("Report definition created.", "success");
      await invalidateAll();
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message || "Failed to create the report definition.";
      setFormError(message);
      showToast(message, "error");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/reports/definitions/${id}`),
    // Audit 30 Dec 2026: toast fired before the list refetched, so the
    // deleted definition remained on screen. Remove optimistically,
    // roll back on error, toast only after the refetch settles.
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ["report-definitions", tenantId] });
      const previous = queryClient.getQueryData(["report-definitions", tenantId]);
      queryClient.setQueryData(["report-definitions", tenantId], (old: any) => {
        if (!old) return old;
        const list = safeArray(old.definitions).filter((d: any) => d.id !== id);
        return { ...old, definitions: list };
      });
      return { previous };
    },
    onSuccess: async () => {
      await invalidateAll();
      showToast("Report definition deleted. Its run history is kept.", "success");
    },
    onError: (err: any, _id: string, context: any) => {
      if (context?.previous) {
        queryClient.setQueryData(["report-definitions", tenantId], context.previous);
      }
      showToast(err?.response?.data?.message || "Failed to delete the definition.", "error");
    },
  });

  const runMutation = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/reports/definitions/${id}/run`),
    onSuccess: async (res: any) => {
      const rowCount = res?.data?.data?.rowCount ?? res?.data?.rowCount ?? 0;
      showToast(`Report ran: ${rowCount} row(s).`, "success");
      await invalidateAll();
    },
    onError: (err: any) => {
      showToast(err?.response?.data?.message || "Report run failed.", "error");
    },
  });

  const downloadCsv = async (id: string, fileName: string) => {
    try {
      const res = await fetch(`/api/v1/reports/definitions/${id}/run?format=csv`, {
        credentials: "include",
        method: "POST",
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileName}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      await invalidateAll();
    } catch {
      showToast("CSV download failed.", "error");
    }
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.reports.view]}>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileText size={24} /> Reports
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Build custom reports, run them on demand as CSV, or schedule them — the daily 06:00 UTC job
            emails the CSV to the recipients. Early-warning flags below use attendance, fees and marks
            only (no AI quota).
          </p>
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">New report definition</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Report name, e.g. Monthly attendance"
              className="border rounded px-3 py-2 text-sm" />
            <select value={type} onChange={(e) => setType(e.target.value)} className="border rounded px-3 py-2 text-sm">
              {Object.entries(TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <input value={classGrade} onChange={(e) => setClassGrade(e.target.value)} placeholder="Class filter (optional, e.g. Class 1)"
              className="border rounded px-3 py-2 text-sm" />
            <input value={month} onChange={(e) => setMonth(e.target.value)} placeholder="Fee month (optional, e.g. December 2026)"
              className="border rounded px-3 py-2 text-sm" />
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Current term (marks / early-warning)"
              className="border rounded px-3 py-2 text-sm" />
            <input value={previousTerm} onChange={(e) => setPreviousTerm(e.target.value)} placeholder="Previous term (early-warning marks drop)"
              className="border rounded px-3 py-2 text-sm" />
            <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="border rounded px-3 py-2 text-sm">
              <option value="none">No schedule (manual only)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly (Monday)</option>
              <option value="monthly">Monthly (1st)</option>
            </select>
            <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="Recipients, comma-separated emails"
              className="border rounded px-3 py-2 text-sm" />
          </div>
          {frequency !== "none" && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Schedule enabled
            </label>
          )}
          {formError && <p className="text-sm text-red-700">{formError}</p>}
          <button
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !name.trim()}
            className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold disabled:opacity-50"
          >
            {createMutation.isPending ? <Loader2 size={15} className="animate-spin inline" /> : "Create definition"}
          </button>
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3">Definitions</h2>
          {definitionsQuery.isLoading ? (
            <TableSkeleton />
          ) : definitions.length === 0 ? (
            <p className="text-sm text-gray-600">No report definitions yet. Create one above.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Name</th>
                    <th className="py-2 pr-2">Type</th>
                    <th className="py-2 pr-2">Schedule</th>
                    <th className="py-2 pr-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {definitions.map((d: any) => (
                    <tr key={d.id} className="border-b">
                      <td className="py-2 pr-2 font-medium">{d.name}</td>
                      <td className="py-2 pr-2">{TYPE_LABELS[d.type] || d.type}</td>
                      <td className="py-2 pr-2">
                        {d.schedule?.frequency && d.schedule.frequency !== "none"
                          ? `${d.schedule.frequency}${d.schedule.enabled ? "" : " (paused)"} → ${(d.schedule.recipients || []).join(", ")}`
                          : "Manual only"}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex gap-2">
                          <button onClick={() => runMutation.mutate(d.id)} disabled={runMutation.isPending}
                            className="text-blue-700 hover:underline flex items-center gap-1">
                            <Play size={13} /> Run
                          </button>
                          <button onClick={() => downloadCsv(d.id, d.name)}
                            className="text-blue-700 hover:underline flex items-center gap-1">
                            <Download size={13} /> CSV
                          </button>
                          <button onClick={() => deleteMutation.mutate(d.id)}
                            className="text-red-700 hover:underline flex items-center gap-1">
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2">
            <AlertTriangle size={18} className="text-amber-600" /> Early warning — at-risk students
          </h2>
          <p className="text-sm text-gray-600 mb-3">
            Attendance below 75% (last 30 days, ≥5 marked days), fee overdue, or marks down more than 15
            points vs the previous term. Set the terms above to enable the marks-drop check.
          </p>
          {warningsQuery.isLoading ? (
            <TableSkeleton />
          ) : flags.length === 0 ? (
            <p className="text-sm text-gray-600">No students flagged right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Student</th>
                    <th className="py-2 pr-2">Class</th>
                    <th className="py-2 pr-2">Reasons</th>
                    <th className="py-2 pr-2">Attendance</th>
                    <th className="py-2 pr-2">Overdue</th>
                    <th className="py-2 pr-2">Marks drop</th>
                  </tr>
                </thead>
                <tbody>
                  {flags.map((f: any) => (
                    <tr key={f.studentId} className="border-b">
                      <td className="py-2 pr-2 font-medium">{f.studentName}</td>
                      <td className="py-2 pr-2">{f.classGrade}</td>
                      <td className="py-2 pr-2">{(f.reasons || []).map((r: string) => REASON_LABELS[r] || r).join(", ")}</td>
                      <td className="py-2 pr-2">{f.attendanceRate === null ? "—" : `${f.attendanceRate}% (${f.markedDays}d)`}</td>
                      <td className="py-2 pr-2">{f.overdueFees > 0 ? `${f.overdueFees} fee(s), Rs ${f.overdueAmount}` : "—"}</td>
                      <td className="py-2 pr-2">{f.marksDrop === null ? "—" : `${f.marksDrop} pts`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2">
            <Clock size={18} /> Run history
          </h2>
          {runsQuery.isLoading ? (
            <TableSkeleton />
          ) : runs.length === 0 ? (
            <p className="text-sm text-gray-600">No reports run yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Date</th>
                    <th className="py-2 pr-2">Report</th>
                    <th className="py-2 pr-2">Trigger</th>
                    <th className="py-2 pr-2">Rows</th>
                    <th className="py-2 pr-2">Emailed</th>
                    <th className="py-2 pr-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r: any) => (
                    <tr key={r.id} className="border-b">
                      <td className="py-2 pr-2">{formatDateValue(r.createdAt)}</td>
                      <td className="py-2 pr-2">{r.definitionName}</td>
                      <td className="py-2 pr-2">{r.triggeredBy}</td>
                      <td className="py-2 pr-2">{r.rowCount}</td>
                      <td className="py-2 pr-2">{r.emailed ?? 0}{(r.failed ?? 0) > 0 ? ` (${r.failed} failed)` : ""}</td>
                      <td className="py-2 pr-2">
                        <span className={`px-2 py-0.5 rounded text-xs font-semibold ${RUN_STATUS_STYLES[r.status] || ""}`}>
                          {r.status}
                        </span>
                        {r.error && <span className="block text-xs text-red-700">{String(r.error).slice(0, 120)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </RequirePermission>
  );
}
