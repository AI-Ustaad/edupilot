"use client";
import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Calendar } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useClasses } from "@/hooks/useClasses";
import { useSections } from "@/hooks/useSections";
import { useSettings } from "@/hooks/useSettings";
import { useCreateAssignment } from "@/hooks/useTeacher";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";

export default function CreateAssignmentPage() {
  const router = useRouter();
  const { data: classes = [] } = useClasses();
  const { data: settings } = useSettings();
  const subjects = settings?.subjects || [];
  const uniqueClasses = useMemo(() => extractUniqueClasses(classes), [classes]);
  const createMutation = useCreateAssignment();

  const [form, setForm] = useState({ title: "", description: "", classGrade: "", section: "", subject: "", dueDate: "", totalMarks: 100 });
  const [error, setError] = useState("");

  // T8: sections from tenant data (sections collection for the selected
  // class, else the published config), never the literal ["A","B","C"].
  // Empty until a class is picked, as before.
  const { sections: classSections, isDefault: sectionsAreDefault } = useSections(form.classGrade || undefined);
  const availableSections = form.classGrade ? classSections : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title || !form.classGrade || !form.section || !form.subject) {
      return setError("Please fill all required fields.");
    }
    setError("");
    createMutation.mutate(form, { onSuccess: () => router.push("/teacher/assignments") });
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.assignments.create]}>
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2"><Plus className="text-blue-600" /> Create Assignment</h1>
        {error && <div className="bg-red-50 text-red-700 p-4 rounded-xl font-bold">{error}</div>}

        <form onSubmit={handleSubmit} className="bg-white border border-gray-200 rounded-2xl p-6 space-y-5 shadow-sm">
          <div>
            <label className="text-sm font-bold text-gray-700 block mb-1">Title *</label>
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500" required />
          </div>
          <div>
            <label className="text-sm font-bold text-gray-700 block mb-1">Description</label>
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-bold text-gray-700 block mb-1">Class *</label>
              <select value={form.classGrade} onChange={(e) => setForm({ ...form, classGrade: e.target.value, section: "" })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500" required>
                <option value="">Select Class</option>
                {uniqueClasses.map((cls: string) => <option key={cls} value={cls}>{cls}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm font-bold text-gray-700 block mb-1">Section *</label>
              <select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500 disabled:opacity-50" required disabled={!form.classGrade}>
                <option value="">Select Section</option>
                {availableSections.map((sec: string) => <option key={sec} value={sec}>{sec}</option>)}
              </select>
              {sectionsAreDefault && form.classGrade && <p className="text-[11px] text-gray-500 mt-1">Default section — configure sections in School Setup.</p>}
            </div>
            <div>
              <label className="text-sm font-bold text-gray-700 block mb-1">Subject *</label>
              <input type="text" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500" list="subject-list" required />
              <datalist id="subject-list">{subjects.map((s: string) => <option key={s} value={s} />)}</datalist>
            </div>
            <div>
              <label className="text-sm font-bold text-gray-700 block mb-1">Due Date</label>
              <div className="relative">
                <Calendar size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="w-full border border-gray-300 rounded-xl p-3 pl-10 bg-gray-50 focus:ring-2 focus:ring-blue-500" />
              </div>
            </div>
            <div>
              <label className="text-sm font-bold text-gray-700 block mb-1">Total Marks</label>
              <input type="number" min={1} max={1000} value={form.totalMarks} onChange={(e) => setForm({ ...form, totalMarks: Number(e.target.value) || 100 })} className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-blue-500" required />
            </div>
          </div>
          <button type="submit" disabled={createMutation.isPending} className="w-full bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition disabled:opacity-50">
            {createMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />} Create Assignment
          </button>
        </form>
      </div>
    </RequirePermission>
  );
}
