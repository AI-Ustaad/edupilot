"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Download, FileText, CheckCircle, RotateCcw } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useStudents } from "@/hooks/useStudents";
import { useToast } from "@/components/ToastProvider";
import { TableSkeleton } from "@/components/Skeletons";

function statusPill(status: string, late?: boolean) {
  const base = "px-2.5 py-1 rounded-full text-xs font-bold border";
  if (status === "graded") return <span className={`${base} bg-emerald-50 text-emerald-700 border-emerald-200`}>Graded</span>;
  if (status === "submitted") return <span className={`${base} bg-blue-50 text-blue-700 border-blue-200`}>{late ? "Submitted (Late)" : "Submitted"}</span>;
  return <span className={`${base} bg-gray-100 text-gray-600 border-gray-200`}>Assigned</span>;
}

function formatTs(v: any): string {
  if (!v) return "—";
  const d = v?.toDate ? v.toDate() : new Date(v);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

export default function SubmissionsPage() {
  const searchParams = useSearchParams();
  const assignmentId = searchParams.get("assignmentId");
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const { data: assignment = null } = useQuery({
    queryKey: ["assignment", assignmentId],
    queryFn: async () => {
      if (!assignmentId) return null;
      const res = await apiClient.get(`/assignments/${assignmentId}`);
      return safeObject(res?.data?.data ?? res?.data);
    },
    enabled: !!assignmentId,
  });

  const { data: submissions = [], isLoading } = useQuery({
    queryKey: ["submissions", assignmentId],
    queryFn: async () => {
      if (!assignmentId) return [];
      const res = await apiClient.get(`/assignments/submit?assignmentId=${assignmentId}`);
      return safeArray(res);
    },
    enabled: !!assignmentId,
  });

  const { data: students = [] } = useStudents(
    assignment ? { classGrade: assignment.classGrade, section: assignment.section } : undefined
  );

  const [marks, setMarks] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  const gradeMutation = useMutation({
    mutationFn: async ({ submissionId, marksObtained, fb }: { submissionId: string; marksObtained: number; fb: string }) =>
      apiClient.post(`/assignments/${assignmentId}/grade`, { submissionId, marksObtained, feedback: fb }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["submissions", assignmentId] });
      showToast("Submission graded successfully!", "success");
    },
    onError: (e: any) => showToast(e?.response?.data?.message || "Failed to grade submission.", "error"),
  });

  const reopenMutation = useMutation({
    mutationFn: async (submissionId: string) =>
      apiClient.post(`/assignments/${assignmentId}/reopen`, { submissionId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["submissions", assignmentId] });
      showToast("Submission reopened for resubmission.", "success");
    },
    onError: (e: any) => showToast(e?.response?.data?.message || "Failed to reopen submission.", "error"),
  });

  if (isLoading) return <div className="p-8"><TableSkeleton rows={4} cols={4} /></div>;

  const totalMarks = assignment?.totalMarks ?? 100;
  const byStudent = new Map((submissions as any[]).map((s) => [s.studentId, s]));
  // Roster rows: every class student with their status, then any submission
  // from a student no longer on the roster.
  const rows = [
    ...(students as any[]).map((st: any) => ({ student: st, submission: byStudent.get(st.id) ?? null })),
    ...(submissions as any[]).filter((s: any) => !(students as any[]).some((st: any) => st.id === s.studentId))
      .map((s: any) => ({ student: { id: s.studentId, fullName: s.studentName }, submission: s })),
  ];

  return (
    <RequirePermission permissions={[PERMISSIONS.assignments.view]}>
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2"><FileText className="text-blue-600" /> Submissions</h1>
        {assignment && (
          <p className="text-sm text-gray-500 font-medium">
            {assignment.title} — {assignment.subject} • {assignment.classGrade} {assignment.section} • Total marks: {totalMarks}
            {assignment.dueDate ? ` • Due: ${String(assignment.dueDate).slice(0, 10)}` : ""}
          </p>
        )}

        {rows.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm font-medium">No students in this class yet.</div>
        ) : (
          <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs">Student</th>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs">Status</th>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs">Submission</th>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs">Submitted At</th>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs">Grade (/{totalMarks})</th>
                    <th className="p-4 font-bold uppercase tracking-wider text-xs text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map(({ student, submission }: any) => {
                    const status = submission?.status ?? (submission ? "submitted" : "assigned");
                    const gradeValue = marks[submission?.id] ?? (submission?.marksObtained ?? "");
                    const fbValue = feedback[submission?.id] ?? (submission?.feedback ?? "");
                    return (
                      <tr key={student.id} className="hover:bg-gray-50 transition-colors align-top">
                        <td className="p-4 font-bold text-gray-900">{student.fullName || student.name || "—"}</td>
                        <td className="p-4">{statusPill(status, submission?.late)}</td>
                        <td className="p-4 text-gray-600 font-medium">
                          {submission ? (
                            <div className="space-y-1">
                              {submission.fileUrl ? (
                                <a href={submission.fileUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                                  <Download size={14} /> {submission.fileName || "Download file"}
                                </a>
                              ) : null}
                              {submission.textContent ? (
                                <p className="text-gray-700 whitespace-pre-wrap max-w-xs">{submission.textContent}</p>
                              ) : null}
                              {!submission.fileUrl && !submission.textContent ? "—" : null}
                            </div>
                          ) : "—"}
                        </td>
                        <td className="p-4 text-gray-500 font-medium">{submission ? formatTs(submission.submittedAt || submission.createdAt) : "—"}</td>
                        <td className="p-4">
                          {submission && status !== "assigned" ? (
                            <div className="space-y-2 w-44">
                              <input
                                type="number" min={0} max={totalMarks}
                                value={gradeValue}
                                onChange={(e) => setMarks({ ...marks, [submission.id]: e.target.value })}
                                placeholder={`0–${totalMarks}`}
                                className="w-full border rounded-lg p-2 text-sm"
                              />
                              <input
                                type="text"
                                value={fbValue}
                                onChange={(e) => setFeedback({ ...feedback, [submission.id]: e.target.value })}
                                placeholder="Feedback (optional)"
                                className="w-full border rounded-lg p-2 text-sm"
                              />
                              {status === "graded" && (
                                <p className="text-xs text-emerald-700 font-bold">Graded: {submission.marksObtained}/{totalMarks}{submission.gradedAt ? ` • ${formatTs(submission.gradedAt)}` : ""}</p>
                              )}
                            </div>
                          ) : "—"}
                        </td>
                        <td className="p-4 text-right">
                          {submission && status !== "assigned" && (
                            <div className="flex flex-col items-end gap-2">
                              <button
                                onClick={() => {
                                  const m = Number(gradeValue);
                                  if (gradeValue === "" || isNaN(m) || m < 0 || m > totalMarks) {
                                    showToast(`Enter marks between 0 and ${totalMarks}.`, "error");
                                    return;
                                  }
                                  gradeMutation.mutate({ submissionId: submission.id, marksObtained: m, fb: fbValue });
                                }}
                                disabled={gradeMutation.isPending}
                                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg inline-flex items-center gap-2 text-sm font-bold transition disabled:opacity-50"
                              >
                                {gradeMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                                {status === "graded" ? "Re-grade" : "Save Grade"}
                              </button>
                              {status === "graded" && (
                                <button
                                  onClick={() => reopenMutation.mutate(submission.id)}
                                  disabled={reopenMutation.isPending}
                                  className="text-amber-600 hover:bg-amber-50 px-3 py-1.5 rounded-lg inline-flex items-center gap-1 text-xs font-bold transition disabled:opacity-50"
                                >
                                  <RotateCcw size={14} /> Reopen
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
