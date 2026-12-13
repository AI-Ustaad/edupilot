"use client";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, Clock } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentTimetable } from "@/hooks/useParents";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function TimetableContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: entries = [], isLoading, error } = useParentTimetable(effectiveId || undefined);

  const byDay: Record<string, any[]> = {};
  for (const e of entries as any[]) {
    const day = e.day || "—";
    if (!byDay[day]) byDay[day] = [];
    byDay[day].push(e);
  }
  const days = Object.keys(byDay).sort(
    (a, b) => (DAY_ORDER.indexOf(a) === -1 ? 99 : DAY_ORDER.indexOf(a)) - (DAY_ORDER.indexOf(b) === -1 ? 99 : DAY_ORDER.indexOf(b))
  );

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
        <p>Failed to load timetable.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Class Timetable","کلاس ٹائم ٹیبل")}</h1>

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

          {entries.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
              <Clock size={48} className="text-gray-300" />
              <p className="font-medium">No timetable entries for this class yet.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {days.map((day) => (
                <div key={day} className="bg-white border rounded-2xl shadow-sm overflow-hidden">
                  <div className="p-4 border-b bg-gray-50 font-black text-gray-900">{day}</div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500 uppercase text-xs">
                        <th className="p-4">Period</th>
                        <th className="p-4">Subject</th>
                        <th className="p-4">Teacher</th>
                        <th className="p-4">{tr("Time","وقت")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...byDay[day]].sort((a: any, b: any) => String(a.period || "").localeCompare(String(b.period || ""), undefined, { numeric: true })).map((e: any, i: number) => (
                        <tr key={e.id || i} className="border-t">
                          <td className="p-4 font-bold">{e.period || "—"}</td>
                          <td className="p-4">{e.subject || "—"}</td>
                          <td className="p-4">{e.teacher || "—"}</td>
                          <td className="p-4">{e.startTime || e.time ? `${e.startTime || e.time}${e.endTime ? ` – ${e.endTime}` : ""}` : tr("Time not set","وقت مقرر نہیں")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ParentTimetablePage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <TimetableContent />
      </Suspense>
    </RequirePermission>
  );
}
