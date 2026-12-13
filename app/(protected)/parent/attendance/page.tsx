"use client";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, CalendarCheck } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentAttendance } from "@/hooks/useParents";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";
import { computeStudentAttendanceStats } from "@/lib/attendance/student-attendance";

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

function AttendanceContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: records = [], isLoading, error } = useParentAttendance(effectiveId || undefined);

  const childName = (id: string) => {
    const c = (children as any[]).find((x) => x.student?.id === id);
    return c?.student?.fullName || "—";
  };

  // Canonical stats — same helper + full record set as the parent
  // dashboard summary, so both surfaces always agree (13 Dec 2026:
  // dashboard 66.7% vs page 100% 5/5). Denominator = marked days.
  const stats = computeStudentAttendanceStats(records as any);
  const present = stats.present;
  const total = stats.marked;
  const pct = stats.percentage;

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load attendance.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Attendance History","حاضری کی تاریخ")}</h1>
      {children.length > 0 && (() => {
        const selected = (children as any[]).find((c) => c.student?.id === effectiveId) || (children as any[])[0];
        const label = formatClassSectionLabel(selected?.student?.classGrade, selected?.student?.section);
        return (
          <p className="text-sm font-bold text-gray-500 -mt-4">
            {selected?.student?.fullName}{label ? ` — ${label}` : ""}
          </p>
        );
      })()}

      {children.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <Users size={48} className="text-gray-300" />
          <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
        </div>
      ) : (
        <>
          {children.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {(children as any[]).map((c) => (
                <button
                  key={c.student?.id}
                  onClick={() => setSelectedId(c.student?.id)}
                  className={`px-4 py-2 rounded-xl font-bold text-sm border ${effectiveId === c.student?.id ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-700 border-gray-200"}`}
                >
                  {c.student?.fullName} ({formatClassSectionLabel(c.student?.classGrade, c.student?.section) || "N/A"})
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-4">
            <div className="bg-white border rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-bold uppercase text-gray-500">Days Marked</p>
              <p className="text-2xl font-black text-gray-900">{total}</p>
            </div>
            <div className="bg-white border rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-bold uppercase text-gray-500">Present</p>
              <p className="text-2xl font-black text-green-600">{present}</p>
              {stats.late > 0 && (
                <p className="text-[11px] font-bold text-gray-500">incl. {stats.late} late</p>
              )}
            </div>
            <div className="bg-white border rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-bold uppercase text-gray-500">Attendance</p>
              <p className="text-2xl font-black text-gray-900">{pct === null ? "—" : `${pct}%`}</p>
              <p className="text-[11px] font-bold text-gray-500">
                {total > 0 ? `${present}/${total} marked days` : "no marked days"}
              </p>
            </div>
          </div>

          {total === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
              <CalendarCheck size={48} className="text-gray-300" />
              <p className="font-medium">No attendance records yet.</p>
            </div>
          ) : (
            <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-gray-500 uppercase text-xs">
                    <th className="p-4">Date</th>
                    <th className="p-4">Student</th>
                    <th className="p-4">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {[...records].sort((a: any, b: any) => String(b.date || "").localeCompare(String(a.date || ""))).map((r: any, i: number) => (
                    <tr key={r.id || i} className="border-t">
                      <td className="p-4 font-medium">{formatDate(r.date)}</td>
                      <td className="p-4">{childName(r.studentId)}</td>
                      <td className="p-4">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${String(r.status || "").toLowerCase() === "present" ? "bg-green-100 text-green-700" : String(r.status || "").toLowerCase() === "leave" ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}`}>
                          {r.status || "—"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ParentAttendancePage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <AttendanceContent />
      </Suspense>
    </RequirePermission>
  );
}
