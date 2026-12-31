"use client";
import { useState, useMemo } from "react";
import { Loader2, Plus, Eye, CheckCircle, Trash2 } from "lucide-react";
import Link from "next/link";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useClasses } from "@/hooks/useClasses";
import { useSections } from "@/hooks/useSections";
import { useSettings } from "@/hooks/useSettings";
import { useToast } from "@/components/ToastProvider";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { TableSkeleton } from "@/components/Skeletons";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";

interface Question { question: string; options: string[]; correct: string | string[]; type?: "single" | "multi"; marks?: number; }

export default function TeacherQuizzesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [quizToDelete, setQuizToDelete] = useState<{ id: string; title: string } | null>(null);

  const { data: quizzes = [], isLoading } = useQuery({
    queryKey: ["quizzes", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/quizzes");
      const data = res.data;
      return safeArray(data?.data || data);
    },
    staleTime: 0,
  });

  const { data: classesData = [] } = useClasses();
  const { data: settings } = useSettings();
  const subjects = settings?.subjects || [];
  
  const uniqueClasses = useMemo(() => extractUniqueClasses(classesData), [classesData]);

  const [title, setTitle] = useState("");
  const [classGrade, setClassGrade] = useState("");
  const [section, setSection] = useState("");
  const [subject, setSubject] = useState("");
  const [mode, setMode] = useState<"quiz" | "exam">("quiz");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [term, setTerm] = useState("Final Exams");
  const [questions, setQuestions] = useState<Question[]>([{ question: "", options: ["", "", "", ""], correct: "", type: "single", marks: 1 }]);

  const createMutation = useMutation({
    mutationFn: async (data: any) => apiClient.post("/quizzes", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      await queryClient.refetchQueries({ queryKey: ["quizzes"] });
      showToast("Quiz published successfully!", "success");
      setTitle(""); setClassGrade(""); setSection(""); setSubject("");
      setMode("quiz"); setDurationMinutes(30); setTerm("Final Exams");
      setQuestions([{ question: "", options: ["", "", "", ""], correct: "", type: "single", marks: 1 }]);
    },
    onError: () => showToast("Failed to create quiz.", "error"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/quizzes/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      await queryClient.refetchQueries({ queryKey: ["quizzes"] });
      showToast("Quiz deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete quiz.", "error"),
  });

  // T8: sections from tenant data (sections collection for the selected
  // class, else the published config), never the literal ["A","B","C"].
  // Empty until a class is picked, as before.
  const { sections: classSections, isDefault: sectionsAreDefault } = useSections(classGrade || undefined);
  const availableSections = classGrade ? classSections : [];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !classGrade || !section || questions.length === 0) return;
    if (mode === "exam" && (!durationMinutes || durationMinutes < 1 || durationMinutes > 180)) return;
    createMutation.mutate({
      title, classGrade, section, subject, mode,
      ...(mode === "exam" ? { durationMinutes, term } : {}),
      questions: questions.map((q) => ({
        ...q,
        correct: q.type === "multi"
          ? (Array.isArray(q.correct) ? q.correct : String(q.correct || "").split(",").map((x) => x.trim()).filter(Boolean))
          : (Array.isArray(q.correct) ? q.correct[0] ?? "" : q.correct),
      })),
    });
  };

  if (isLoading) return <div className="p-8"><TableSkeleton rows={5} cols={4} /></div>;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-black text-gray-900">Manage Quizzes</h1>

      <RequirePermission permissions={[PERMISSIONS.quizzes.create]}>
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-4">Create New Quiz</h2>
          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input placeholder="Quiz Title" value={title} onChange={e => setTitle(e.target.value)} className="border bg-gray-50 rounded-xl p-3" required />
              <select value={classGrade} onChange={e => { setClassGrade(e.target.value); setSection(""); }} className="border bg-gray-50 rounded-xl p-3" required>
                <option value="">Select Class</option>
                {uniqueClasses.map((cls: string) => <option key={cls} value={cls}>{cls}</option>)}
              </select>
              <div>
                <select value={section} onChange={e => setSection(e.target.value)} className="w-full border bg-gray-50 rounded-xl p-3 disabled:opacity-50" required disabled={!classGrade}>
                  <option value="">Select Section</option>
                  {availableSections.map((s: string) => <option key={s} value={s}>{s}</option>)}
                </select>
                {sectionsAreDefault && classGrade && <p className="text-[11px] text-gray-500 mt-1">Default section — configure sections in School Setup.</p>}
              </div>
              <input type="text" placeholder="Subject" value={subject} onChange={e => setSubject(e.target.value)} list="subject-list" className="border bg-gray-50 rounded-xl p-3" required />
              <datalist id="subject-list">{subjects.map(s => <option key={s} value={s} />)}</datalist>
              <select value={mode} onChange={e => setMode(e.target.value as "quiz" | "exam")} className="border bg-gray-50 rounded-xl p-3" title="Quiz = untimed practice; Exam = timed, one attempt, auto-graded into marks">
                <option value="quiz">Quiz (untimed practice)</option>
                <option value="exam">Exam (timed, one attempt)</option>
              </select>
              {mode === "exam" && (
                <>
                  <input type="number" min={1} max={180} placeholder="Duration (minutes)" value={durationMinutes} onChange={e => setDurationMinutes(Number(e.target.value))} className="border bg-gray-50 rounded-xl p-3" required />
                  <select value={term} onChange={e => setTerm(e.target.value)} className="border bg-gray-50 rounded-xl p-3">
                    <option value="Final Exams">Final Exams</option>
                    <option value="1st Term">1st Term</option>
                    <option value="2nd Term">2nd Term</option>
                  </select>
                </>
              )}
            </div>

            <div className="space-y-4">
              <h3 className="font-bold text-gray-800 border-b pb-2">Questions</h3>
              {questions.map((q, qIndex) => (
                <div key={qIndex} className="bg-gray-50 border p-5 rounded-xl space-y-3 relative shadow-sm">
                  <span className="absolute -top-3 -left-3 bg-blue-600 text-white w-7 h-7 rounded-full flex items-center justify-center font-bold text-sm">{qIndex + 1}</span>
                  <input placeholder={`Question ${qIndex + 1}`} value={q.question} onChange={e => { const arr = [...questions]; arr[qIndex].question = e.target.value; setQuestions(arr); }} className="w-full border rounded-lg p-3" required />
                  <div className="grid grid-cols-2 gap-3">
                    <select value={q.type || "single"} onChange={e => { const arr = [...questions]; arr[qIndex].type = e.target.value as "single" | "multi"; setQuestions(arr); }} className="border rounded-lg p-3 bg-white">
                      <option value="single">Single answer</option>
                      <option value="multi">Multiple answers (partial credit)</option>
                    </select>
                    <input type="number" min={0.5} max={100} step={0.5} placeholder="Marks" value={q.marks ?? 1} onChange={e => { const arr = [...questions]; arr[qIndex].marks = Number(e.target.value) || 1; setQuestions(arr); }} className="border rounded-lg p-3" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {q.options.map((opt, optIndex) => (
                      <input key={optIndex} placeholder={`Option ${optIndex + 1}`} value={opt} onChange={e => { const arr = [...questions]; arr[qIndex].options[optIndex] = e.target.value; setQuestions(arr); }} className="border rounded-lg p-3" required />
                    ))}
                  </div>
                  <input
                    placeholder={q.type === "multi" ? "Correct Answers (comma-separated, must match options exactly)" : "Correct Answer (Must match exactly)"}
                    value={Array.isArray(q.correct) ? q.correct.join(", ") : q.correct}
                    onChange={e => {
                      const arr = [...questions];
                      // Raw string while typing so spaces survive;
                      // parsed to an array on submit (30 Dec audit).
                      arr[qIndex].correct = e.target.value;
                      setQuestions(arr);
                    }}
                    className="w-full border-2 border-green-400 bg-green-50 rounded-lg p-3" required />
                </div>
              ))}
              <button type="button" onClick={() => setQuestions([...questions, { question: "", options: ["", "", "", ""], correct: "", type: "single", marks: 1 }])} className="text-blue-600 font-bold flex items-center gap-1 bg-blue-50 px-4 py-2 rounded-lg">
                <Plus size={16} /> Add Question
              </button>
            </div>

            <button type="submit" disabled={createMutation.isPending} className="w-full bg-blue-600 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50">
              {createMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <CheckCircle size={18} />} Publish Quiz
            </button>
          </form>
        </div>
      </RequirePermission>

      <div className="bg-white border rounded-2xl overflow-hidden shadow-sm">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="p-4 font-bold">Title</th>
              <th className="p-4 font-bold">Class</th>
              <th className="p-4 font-bold">Mode</th>
              <th className="p-4 font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {quizzes.length === 0 ? (
              <tr><td colSpan={4} className="p-8 text-center text-gray-400">No quizzes created yet.</td></tr>
            ) : (
              quizzes.map((q: any) => (
                <tr key={q.id} className="hover:bg-gray-50">
                  <td className="p-4 font-bold text-gray-900">{q.title}</td>
                  <td className="p-4 text-gray-700 font-medium">{q.classGrade} {q.section}</td>
                  <td className="p-4">
                    {(q.mode ?? "quiz") === "exam" ? (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        Exam • {q.durationMinutes ?? "—"} min • {q.totalMarks ?? (q.questions?.length || 0)} marks
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-600 border border-gray-200">Quiz</span>
                    )}
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex justify-end items-center gap-2">
                      <Link href={`/teacher/quizzes/results?quizId=${q.id}`} className="text-blue-600 hover:bg-blue-50 px-3 py-2 rounded-lg inline-flex items-center gap-1 text-sm font-bold border border-blue-100">
                        <Eye size={16} /> Results
                      </Link>
                      <button
                        onClick={() => setQuizToDelete({ id: q.id, title: q.title })}
                        disabled={deleteMutation.isPending && deleteMutation.variables === q.id}
                        className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition disabled:opacity-50"
                        title="Delete Quiz"
                      >
                        {deleteMutation.isPending && deleteMutation.variables === q.id ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <Trash2 size={16} />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDeleteModal
        isOpen={!!quizToDelete}
        title="Delete Quiz"
        description="Are you sure you want to delete this quiz? All student attempts and results for this quiz will be permanently removed."
        itemName={quizToDelete ? quizToDelete.title : undefined}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => {
          if (!quizToDelete) return;
          deleteMutation.mutate(quizToDelete.id, {
            onSettled: () => setQuizToDelete(null),
          });
        }}
        onCancel={() => setQuizToDelete(null)}
      />
    </div>
  );
}
