"use client";
import { useParentLang } from "@/hooks/useParentLang";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, Timer, Play, CheckCircle, Award } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentExams } from "@/hooks/useParents";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { useToast } from "@/components/ToastProvider";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function fmtRemaining(expiresAt: any, now: number): string {
  const end = new Date(expiresAt?.toDate ? expiresAt.toDate() : expiresAt).getTime();
  const s = Math.max(0, Math.floor((end - now) / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function ExamsContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const effectiveName = (children as any[]).find((c) => c.student?.id === effectiveId)?.student?.fullName || "";
  const { data: exams = [], isLoading, error } = useParentExams(effectiveId || undefined);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [activeExamId, setActiveExamId] = useState<string | null>(null);

  const startMutation = useMutation({
    mutationFn: async (exam: any) =>
      apiClient.post("/parents/exams/start", { quizId: exam.id, studentId: effectiveId, studentName: effectiveName }),
    onSuccess: async (_res, exam: any) => {
      await queryClient.invalidateQueries({ queryKey: ["parents", "exams"] });
      setActiveExamId(exam.id);
      showToast("Exam started — the timer is running.", "success");
    },
    onError: (e: any) => showToast(e?.response?.data?.message || "Failed to start exam.", "error"),
  });

  const submitMutation = useMutation({
    mutationFn: async (exam: any) => {
      const payload = (exam.questions || []).map((q: any) => ({
        questionId: q.id,
        selected: answers[q.id] ?? (q.type === "multi" ? [] : ""),
      }));
      return apiClient.post("/parents/exams/submit", {
        quizId: exam.id,
        studentId: effectiveId,
        studentName: effectiveName,
        attemptId: exam.attempt?.id,
        answers: payload,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["parents", "exams"] });
      setActiveExamId(null);
      showToast("Exam submitted — result is ready below.", "success");
    },
    onError: (e: any) => showToast(e?.response?.data?.message || "Failed to submit exam.", "error"),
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
        <p>Failed to load exams.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">{tr("Online Exams","آن لائن امتحانات")}</h1>
      <p className="text-sm text-gray-500 font-medium">
        Timed exams — one attempt per student. The timer shown is for display only; the server enforces the window.
      </p>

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
                  onClick={() => { setSelectedId(c.student?.id); setActiveExamId(null); }}
                  className={`px-4 py-2 rounded-xl font-bold text-sm border ${effectiveId === c.student?.id ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-700 border-gray-200"}`}
                >
                  {c.student?.fullName} ({formatClassSectionLabel(c.student?.classGrade, c.student?.section) || "N/A"})
                </button>
              ))}
            </div>
          )}

          {exams.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
              <Timer size={48} className="text-gray-300" />
              <p className="font-medium">No online exams for this class yet.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {(exams as any[]).map((exam: any) => {
                const submission = exam.submission;
                const attempt = exam.attempt;
                const attemptLive = attempt?.status === "started" && new Date(attempt.expiresAt?.toDate ? attempt.expiresAt.toDate() : attempt.expiresAt).getTime() > now;
                const inProgress = attemptLive || activeExamId === exam.id;

                return (
                  <div key={exam.id} className="bg-white border rounded-2xl p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">Exam</span>
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">{exam.subject || "—"}</span>
                      <span className="text-xs text-gray-500 font-bold">
                        {formatClassSectionLabel(exam.classGrade, exam.section) || "—"} • {exam.durationMinutes ?? "—"} min • {exam.totalMarks ?? (exam.questions?.length || 0)} marks • {exam.term || "Final Exams"}
                      </span>
                      {attemptLive && (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200 inline-flex items-center gap-1">
                          <Timer size={13} /> {fmtRemaining(attempt.expiresAt, now)} left
                        </span>
                      )}
                    </div>
                    <h2 className="font-black text-gray-900">{exam.title}</h2>

                    {submission ? (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
                        <p className="font-black text-emerald-800 flex items-center gap-2">
                          <Award size={18} /> Result: {submission.earned ?? submission.correct}/{submission.totalMarks ?? submission.total} • {submission.percentage ?? 0}% • Grade {submission.grade ?? "—"}
                        </p>
                        {Array.isArray(submission.answers) && submission.answers.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {submission.answers.map((a: any, i: number) => (
                              <span
                                key={a.questionId || i}
                                title={`Q${i + 1}: ${a.earned !== undefined ? `${a.earned}/${a.max} marks` : a.correct === true ? "correct" : a.correct === "partial" ? "partial" : "wrong"}`}
                                className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-xs font-black ${
                                  a.correct === true ? "bg-emerald-100 text-emerald-700" :
                                  a.correct === "partial" ? "bg-amber-100 text-amber-700" :
                                  "bg-red-100 text-red-600"
                                }`}
                              >
                                {i + 1}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="text-xs text-emerald-700 font-medium">This result is already in the marks ledger under {exam.term || "Final Exams"} and visible in Results.</p>
                      </div>
                    ) : attempt?.status === "expired" ? (
                      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm font-bold text-red-700">
                        This attempt expired before submission. Please contact the teacher.
                      </div>
                    ) : inProgress ? (
                      <div className="space-y-4">
                        {(exam.questions || []).map((q: any, qi: number) => (
                          <div key={q.id || qi} className="border rounded-xl p-4 space-y-2 bg-gray-50">
                            <p className="font-bold text-gray-900">
                              Q{qi + 1}. {q.question}
                              <span className="text-xs text-gray-500 font-medium"> ({q.marks ?? 1} mark{(q.marks ?? 1) !== 1 ? "s" : ""}{q.type === "multi" ? " • select all that apply" : ""})</span>
                            </p>
                            <div className="space-y-1.5">
                              {(q.options || []).map((opt: string, oi: number) => {
                                const isMulti = q.type === "multi";
                                const current = answers[q.id];
                                const checked = isMulti
                                  ? Array.isArray(current) && current.includes(opt)
                                  : current === opt;
                                return (
                                  <label key={oi} className="flex items-center gap-2 text-sm font-medium text-gray-700 bg-white border rounded-lg px-3 py-2 cursor-pointer hover:bg-blue-50">
                                    <input
                                      type={isMulti ? "checkbox" : "radio"}
                                      name={`q-${q.id}`}
                                      checked={checked}
                                      onChange={() => {
                                        if (isMulti) {
                                          const arr = Array.isArray(current) ? [...current] : [];
                                          const next = arr.includes(opt) ? arr.filter((o) => o !== opt) : [...arr, opt];
                                          setAnswers({ ...answers, [q.id]: next });
                                        } else {
                                          setAnswers({ ...answers, [q.id]: opt });
                                        }
                                      }}
                                    />
                                    {opt}
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        <button
                          onClick={() => submitMutation.mutate(exam)}
                          disabled={submitMutation.isPending}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 text-sm disabled:opacity-50"
                        >
                          {submitMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                          Submit Exam
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => startMutation.mutate(exam)}
                        disabled={startMutation.isPending}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 text-sm disabled:opacity-50"
                      >
                        {startMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        Start Exam ({exam.durationMinutes ?? "—"} min)
                      </button>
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

export default function ParentExamsPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <ExamsContent />
      </Suspense>
    </RequirePermission>
  );
}
