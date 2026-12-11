"use client";
import { useState, useMemo } from "react";
import { Loader2, Plus, Trash2, Eye, X } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";
import { useLessonPlans, useCreateLessonPlan, useDeleteLessonPlan } from "@/hooks/useTeacher";
import { TableSkeleton } from "@/components/Skeletons";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";

export default function LessonPlannerPage() {
  const { data: plans = [], isLoading } = useLessonPlans();
  const { data: classes = [] } = useClasses();
  const { data: settings } = useSettings();
  const subjects = settings?.subjects || [];
  const uniqueClasses = useMemo(() => extractUniqueClasses(classes), [classes]);
  const createMutation = useCreateLessonPlan();
  const deleteMutation = useDeleteLessonPlan();
  const [planToDelete, setPlanToDelete] = useState<{ id: string; topic: string } | null>(null);
  // 10 Dec 2026 re-audit #21: the list had no View/Open control (only
  // Delete), so a saved plan's details could never be read back. The
  // list query already returns the full record, so the viewer renders
  // from the loaded row — no extra fetch.
  const [planToView, setPlanToView] = useState<any | null>(null);

  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), classGrade: "", subject: "", topic: "", objective: "", materials: "", notes: "" });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form, { onSuccess: () => setForm({ date: new Date().toISOString().slice(0, 10), classGrade: "", subject: "", topic: "", objective: "", materials: "", notes: "" }) });
  };

  if (isLoading) return <div className="p-8"><TableSkeleton rows={4} cols={3} /></div>;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-black text-gray-900">Lesson Planner</h1>

      <RequirePermission permissions={[PERMISSIONS.lessonPlans.create]}>
        <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900">Create Lesson Plan</h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="bg-gray-50 border rounded-xl p-3" required />
            <select value={form.classGrade} onChange={e => setForm({ ...form, classGrade: e.target.value })} className="bg-gray-50 border rounded-xl p-3" required>
              <option value="">Select Class</option>
              {uniqueClasses.map((cls: string) => <option key={cls} value={cls}>{cls}</option>)}
            </select>
            <select value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} className="bg-gray-50 border rounded-xl p-3" required>
              <option value="">Select Subject</option>
              {subjects.map((s: string) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input placeholder="Topic" value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} className="bg-gray-50 border rounded-xl p-3" required />
            <textarea placeholder="Objective" value={form.objective} onChange={e => setForm({ ...form, objective: e.target.value })} className="col-span-2 bg-gray-50 border rounded-xl p-3" rows={2} required />
            <button type="submit" disabled={createMutation.isPending} className="col-span-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50">
              {createMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />} Save Lesson Plan
            </button>
          </form>
        </div>
      </RequirePermission>

      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
            <tr>
              <th className="p-4 text-left font-bold">Date</th>
              <th className="p-4 text-left font-bold">Class</th>
              <th className="p-4 text-left font-bold">Topic</th>
              <th className="p-4 text-right font-bold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {plans.length === 0 ? (
              <tr><td colSpan={4} className="p-6 text-center text-gray-400">No lesson plans yet.</td></tr>
            ) : (
              plans.map((p: any) => (
                <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                  <td className="p-4 font-bold text-gray-900">{p.date}</td>
                  <td className="p-4 text-gray-700 font-medium">{p.classGrade || p.className || p.class || "Class 1"}</td>
                  <td className="p-4 text-gray-700 font-medium">{p.topic}</td>
                  <td className="p-4 text-right">
                    <button
                      onClick={() => setPlanToView(p)}
                      className="text-blue-600 hover:bg-blue-50 p-2 rounded-lg transition"
                      title="View Lesson Plan"
                      aria-label={`View lesson plan ${p.topic}`}
                    >
                      <Eye size={16} />
                    </button>
                    <button
                      onClick={() => setPlanToDelete({ id: p.id, topic: p.topic })}
                      disabled={deleteMutation.isPending && deleteMutation.variables === p.id}
                      className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition disabled:opacity-50"
                      title="Delete Lesson Plan"
                    >
                      {deleteMutation.isPending && deleteMutation.variables === p.id ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Trash2 size={16} />
                      )}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDeleteModal
        isOpen={!!planToDelete}
        title="Delete Lesson Plan"
        description="Are you sure you want to delete this lesson plan?"
        itemName={planToDelete ? planToDelete.topic : undefined}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => {
          if (!planToDelete) return;
          deleteMutation.mutate(planToDelete.id, {
            onSettled: () => setPlanToDelete(null),
          });
        }}
        onCancel={() => setPlanToDelete(null)}
      />

      {/* View lesson plan — read-only details of the saved record. */}
      {planToView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden border border-gray-100">
            <div className="flex items-center justify-between p-6 border-b border-gray-100 bg-gray-50/50">
              <h2 className="text-xl font-black text-gray-900">Lesson Plan</h2>
              <button
                onClick={() => setPlanToView(null)}
                className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium">Date</span>
                <span className="font-bold text-gray-900">{planToView.date || "—"}</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium">Class</span>
                <span className="font-bold text-gray-900">{planToView.classGrade || planToView.className || planToView.class || "—"}</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium">Subject</span>
                <span className="font-bold text-gray-900">{planToView.subject || "—"}</span>
              </div>
              <div className="border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium block mb-1">Topic</span>
                <span className="font-bold text-gray-900">{planToView.topic || "—"}</span>
              </div>
              <div className="border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium block mb-1">Objective</span>
                <span className="text-gray-900 whitespace-pre-wrap">{planToView.objective || "—"}</span>
              </div>
              <div className="border-b border-gray-100 pb-2">
                <span className="text-gray-500 font-medium block mb-1">Materials</span>
                <span className="text-gray-900 whitespace-pre-wrap">{planToView.materials || "—"}</span>
              </div>
              <div>
                <span className="text-gray-500 font-medium block mb-1">Notes</span>
                <span className="text-gray-900 whitespace-pre-wrap">{planToView.notes || "—"}</span>
              </div>
            </div>
            <div className="p-4 border-t border-gray-100 flex justify-end">
              <button
                type="button"
                onClick={() => setPlanToView(null)}
                className="px-5 py-2.5 rounded-xl font-bold text-sm text-gray-600 hover:bg-gray-100 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
