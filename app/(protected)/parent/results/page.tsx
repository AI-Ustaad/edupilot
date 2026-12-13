"use client";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense } from "react";
import { Loader2, AlertCircle, Users, Award } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentResults } from "@/hooks/useParents";
import { summarizeParentResults } from "@/lib/utils/parentResults";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function formatGpa(gpa: number | null | undefined): string {
  return typeof gpa === "number" ? gpa.toFixed(2) : "—";
}

function ResultsContent() {
  const { t: tr } = useParentLang();
  const { data: children = [], isLoading, error } = useParentResults();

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
        <p>Failed to load results.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Results & Marks","نتیجہ اور نمبر")}</h1>

      {children.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <Users size={48} className="text-gray-300" />
          <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
        </div>
      ) : (
        (children as any[]).map((c) => {
          // API returns deduplicated term blocks + GPA; fall back to the
          // same pure summariser over flat results for older payloads.
          const summary = Array.isArray(c.terms)
            ? { terms: c.terms, overallGpa: c.overallGpa ?? null, totalObtained: c.totalObtained ?? c.terms.reduce((s: number, t: any) => s + (t.totalObtained ?? (t.subjects || []).reduce((a: number, m: any) => a + (Number(m.marksObtained) || 0), 0)), 0), totalMax: c.totalMax ?? c.terms.reduce((s: number, t: any) => s + (t.totalMax ?? (t.subjects || []).reduce((a: number, m: any) => a + (Number(m.totalMarks) || 0), 0)), 0) }
            : summarizeParentResults(c.results || []);
          return (
            <div key={c.student?.id} className="bg-white border rounded-2xl shadow-sm overflow-hidden">
              <div className="p-4 border-b flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                  <Award className="text-blue-600" size={20} />
                </div>
                <div className="flex-1">
                  <h2 className="font-black text-gray-900">{c.student?.fullName || "N/A"}</h2>
                  <p className="text-xs text-gray-500 font-bold">{formatClassSectionLabel(c.student?.classGrade, c.student?.section) || "N/A"} | Roll: {c.student?.rollNumber || "N/A"}</p>
                </div>
                {summary.terms.length > 0 && (
                  <div className="text-right">
                    <p className="text-[11px] text-gray-500 font-bold uppercase">{tr("Total", "مجموعہ")}</p>
                    <p className="text-xl font-black text-gray-900">{summary.totalObtained} / {summary.totalMax}</p>
                    <p className="text-[11px] text-gray-500 font-bold uppercase mt-1">Overall GPA</p>
                    <p className="text-xl font-black text-blue-700">{formatGpa(summary.overallGpa)}</p>
                  </div>
                )}
              </div>
              {summary.terms.length === 0 ? (
                <p className="p-6 text-gray-400 font-medium text-center">No marks recorded yet.</p>
              ) : (
                summary.terms.map((t: any) => (
                  <div key={`${t.academicYear || ""}|${t.term}`}>
                    <div className="px-4 py-3 bg-gray-50 border-b flex items-center justify-between">
                      <h3 className="font-bold text-gray-800">
                        {t.term}
                        {t.academicYear ? <span className="text-gray-500 font-medium"> · {t.academicYear}</span> : null}
                      </h3>
                      <p className="text-sm font-bold text-gray-700">
                        Term GPA: <span className="text-blue-700">{formatGpa(t.gpa)}</span>
                      </p>
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-gray-500 uppercase text-xs">
                          <th className="p-4">Subject</th>
                          <th className="p-4">Marks</th>
                          <th className="p-4">Grade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(t.subjects || []).map((m: any, i: number) => (
                          <tr key={m.id || `${m.subject}-${i}`} className="border-t">
                            <td className="p-4">{m.subject || "—"}</td>
                            <td className="p-4 font-bold">{m.marksObtained ?? "—"} / {m.totalMarks ?? "—"}</td>
                            <td className="p-4">
                              <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">{m.grade || "—"}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 bg-blue-50 font-black text-gray-900">
                          <td className="p-4">{tr("Total", "مجموعہ")}</td>
                          <td className="p-4">{t.totalObtained ?? (t.subjects || []).reduce((a: number, m: any) => a + (Number(m.marksObtained) || 0), 0)} / {t.totalMax ?? (t.subjects || []).reduce((a: number, m: any) => a + (Number(m.totalMarks) || 0), 0)}</td>
                          <td className="p-4 text-blue-700">GPA {formatGpa(t.gpa)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ))
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

export default function ParentResultsPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <ResultsContent />
      </Suspense>
    </RequirePermission>
  );
}
