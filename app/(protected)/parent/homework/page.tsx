"use client";
import { isOverdue } from "@/lib/utils/overdue";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, BookOpen } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentHomework } from "@/hooks/useParents";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

function HomeworkContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: homework = [], isLoading, error } = useParentHomework(effectiveId || undefined);

  // Nearest due date first; undated last.
  const sorted = [...(homework as any[])].sort((a, b) => {
    if (!a.dueDate && !b.dueDate) return 0;
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return String(a.dueDate).localeCompare(String(b.dueDate));
  });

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
        <p>Failed to load homework.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Homework","ہوم ورک")}</h1>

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

          {sorted.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
              <BookOpen size={48} className="text-gray-300" />
              <p className="font-medium">No homework for this class yet.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {sorted.map((h: any, i: number) => (
                <div key={h.id || i} className="bg-white border rounded-2xl p-5 shadow-sm space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">{h.subject || "—"}</span>
                    <span className="text-xs text-gray-500 font-bold">
                      {formatClassSectionLabel(h.classGrade, h.section) || "—"}
                    </span>
                    {h.dueDate && (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-yellow-100 text-yellow-700">
                        Due: {formatDate(h.dueDate)}
                      </span>
                    )}
                    {isOverdue(h.dueDate) && (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">{tr("Overdue","تاخیر شدہ")}
                      </span>
                    )}
                  </div>
                  <h2 className="font-black text-gray-900">{h.title || "—"}</h2>
                  {h.description && <p className="text-sm text-gray-600">{h.description}</p>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ParentHomeworkPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <HomeworkContent />
      </Suspense>
    </RequirePermission>
  );
}
