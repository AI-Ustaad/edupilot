"use client";
import { isOverdue } from "@/lib/utils/overdue";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, BookOpen, Upload, CheckCircle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentAssignments } from "@/hooks/useParents";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { useToast } from "@/components/ToastProvider";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

function statusPill(status: string, late?: boolean) {
  const base = "px-3 py-1 rounded-full text-xs font-bold border";
  if (status === "graded") return <span className={`${base} bg-emerald-50 text-emerald-700 border-emerald-200`}>Graded</span>;
  if (status === "submitted") return <span className={`${base} bg-blue-50 text-blue-700 border-blue-200`}>{late ? "Submitted (Late)" : "Submitted"}</span>;
  return <span className={`${base} bg-gray-100 text-gray-600 border-gray-200`}>Assigned</span>;
}

function AssignmentsContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: assignments = [], isLoading, error } = useParentAssignments(effectiveId || undefined);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [textById, setTextById] = useState<Record<string, string>>({});
  const [fileById, setFileById] = useState<Record<string, File | null>>({});

  const submitMutation = useMutation({
    mutationFn: async ({ assignmentId, studentId }: { assignmentId: string; studentId: string }) => {
      const fd = new FormData();
      fd.append("assignmentId", assignmentId);
      fd.append("studentId", studentId);
      fd.append("textContent", textById[assignmentId] || "");
      const file = fileById[assignmentId];
      if (file) fd.append("file", file);
      return apiClient.post("/parents/assignments", fd);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["parents", "assignments"] });
      showToast("Assignment submitted successfully!", "success");
    },
    onError: (e: any) => showToast(e?.response?.data?.message || "Failed to submit assignment.", "error"),
  });

  const sorted = [...(assignments as any[])].sort((a, b) => {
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
        <p>Failed to load assignments.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Assignments","اسائنمنٹس")}</h1>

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
              <p className="font-medium">No assignments for this class yet.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {sorted.map((a: any, i: number) => {
                const sub = a.submission;
                return (
                  <div key={a.id || i} className="bg-white border rounded-2xl p-5 shadow-sm space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">{a.subject || "—"}</span>
                      <span className="text-xs text-gray-500 font-bold">
                        {formatClassSectionLabel(a.classGrade, a.section) || "—"}
                      </span>
                      {a.dueDate && (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-yellow-100 text-yellow-700">
                          Due: {formatDate(a.dueDate)}
                      </span>
                    )}
                    {isOverdue(a.dueDate) && (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">{tr("Overdue","تاخیر شدہ")}
                        </span>
                      )}
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-600">
                        Total marks: {a.totalMarks ?? 100}
                      </span>
                      {statusPill(a.status, a.late)}
                    </div>
                    <h2 className="font-black text-gray-900">{a.title || "—"}</h2>
                    {a.description && <p className="text-sm text-gray-600">{a.description}</p>}

                    {sub && a.status !== "assigned" && (
                      <div className="bg-gray-50 border rounded-xl p-4 space-y-1 text-sm">
                        <p className="font-bold text-gray-800">Your submission{sub.late ? " (late)" : ""}</p>
                        {sub.textContent && <p className="text-gray-700 whitespace-pre-wrap">{sub.textContent}</p>}
                        {sub.fileName && <p className="text-gray-600">File: {sub.fileName}</p>}
                        {a.status === "graded" && (
                          <p className="font-bold text-emerald-700">
                            Grade: {sub.marksObtained ?? "—"}/{a.totalMarks ?? 100}
                            {sub.feedback ? ` — ${sub.feedback}` : ""}
                          </p>
                        )}
                      </div>
                    )}

                    {a.status === "assigned" && (
                      <div className="space-y-3 border-t pt-3">
                        <textarea
                          rows={4}
                          value={textById[a.id] || ""}
                          onChange={(e) => setTextById({ ...textById, [a.id]: e.target.value })}
                          placeholder="Type the assignment answer here…"
                          className="w-full border rounded-xl p-3 text-sm bg-gray-50"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 text-sm font-bold text-gray-600 cursor-pointer border rounded-xl px-3 py-2 bg-white hover:bg-gray-50">
                            <Upload size={16} />
                            {fileById[a.id]?.name || "Attach a file (optional)"}
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => setFileById({ ...fileById, [a.id]: e.target.files?.[0] ?? null })}
                            />
                          </label>
                          <button
                            onClick={() => {
                              if (!(textById[a.id]?.trim()) && !fileById[a.id]) {
                                showToast("Type an answer or attach a file first.", "error");
                                return;
                              }
                              submitMutation.mutate({ assignmentId: a.id, studentId: effectiveId });
                            }}
                            disabled={submitMutation.isPending}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 text-sm disabled:opacity-50"
                          >
                            {submitMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                            Submit Assignment
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ParentAssignmentsPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <AssignmentsContent />
      </Suspense>
    </RequirePermission>
  );
}
