"use client";
import { useState, useMemo } from "react";
import { Search, FileText, Video, Image as ImageIcon, ExternalLink, Loader2, Trash2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";
import { useSyllabus, useCreateSyllabus, useDeleteSyllabus } from "@/hooks/useSyllabus";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useToast } from "@/components/ToastProvider";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";

export default function StudyCenter() {
  const [filters, setFilters] = useState({ classGrade: "", subject: "" });

  const { data: classesData = [] } = useClasses();
  const { data: settings } = useSettings();
  const subjects = settings?.subjects || [];
  const uniqueClasses = useMemo(() => extractUniqueClasses(classesData), [classesData]);

  // useSyllabus can take classGrade to filter results
  const { data: allMaterials = [], isLoading } = useSyllabus(filters.classGrade);
  const materials = filters.subject
    ? allMaterials.filter((m: any) => String(m.subject || "").toLowerCase() === filters.subject.toLowerCase())
    : allMaterials;
  const createMutation = useCreateSyllabus();
  const deleteMutation = useDeleteSyllabus();
  const [materialToDelete, setMaterialToDelete] = useState<any | null>(null);
  const { showToast } = useToast();
  const [form, setForm] = useState({ title: "", classGrade: "", subject: "", type: "link", linkUrl: "", description: "" });
  const [formError, setFormError] = useState("");
  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.classGrade || !form.subject || !form.linkUrl.trim()) {
      setFormError("Title, class, subject and material link are required.");
      return;
    }
    if (!/^https?:\/\//i.test(form.linkUrl.trim())) {
      setFormError("Material link must start with http:// or https://");
      return;
    }
    setFormError("");
    createMutation.mutate(
      { ...form, title: form.title.trim(), linkUrl: form.linkUrl.trim(), fileUrl: form.linkUrl.trim() },
      {
        onSuccess: () => {
          setForm({ title: "", classGrade: "", subject: "", type: "link", linkUrl: "", description: "" });
          showToast("Study material added.", "success");
        },
        onError: (err: any) => {
          const message = extractErrorMessage(err, "Could not add study material.");
          setFormError(message);
          showToast(message, "error");
        },
      }
    );
  };

  const getIcon = (type: string) => {
    if (type === "pdf") return <FileText size={18} />;
    if (type === "video") return <Video size={18} />;
    if (type === "image") return <ImageIcon size={18} />;
    return <ExternalLink size={18} />;
  };

  return (
    <RequirePermission permissions={["videoLectures.view" as any]}>
      <div className="p-6 max-w-6xl mx-auto">
        <h1 className="text-2xl font-black text-gray-900 mb-6">Study Center</h1>

        <RequirePermission permissions={[PERMISSIONS.syllabus.create]}>
          <form onSubmit={handleCreate} className="bg-white border border-gray-200 shadow-sm p-4 mb-6 rounded-xl space-y-3">
            <h2 className="font-bold text-gray-900">Add study material</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Title *" className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
              <select value={form.classGrade} onChange={e => setForm({ ...form, classGrade: e.target.value })} className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                <option value="">Select Class *</option>
                {uniqueClasses.map((cls: string) => (<option key={cls} value={cls}>{cls}</option>))}
              </select>
              <select value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                <option value="">Select Subject *</option>
                {subjects.map((sub: string) => (<option key={sub} value={sub}>{sub}</option>))}
              </select>
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                <option value="link">Link</option>
                <option value="pdf">PDF</option>
                <option value="video">Video</option>
                <option value="image">Image</option>
              </select>
              <input value={form.linkUrl} onChange={e => setForm({ ...form, linkUrl: e.target.value })} placeholder="Material link (https://…) *" className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
              <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Description" className="bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            {formError && <p className="text-sm font-semibold text-red-700">{formError}</p>}
            <button type="submit" disabled={createMutation.isPending} className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold px-6 py-2 rounded-xl transition shadow-sm">
              {createMutation.isPending ? "Adding…" : "Add Material"}
            </button>
          </form>
        </RequirePermission>
        
        <div className="bg-white border border-gray-200 shadow-sm p-4 mb-6 flex flex-wrap gap-4 rounded-xl">
          <select 
            value={filters.classGrade} 
            onChange={e => setFilters({ ...filters, classGrade: e.target.value })} 
            className="bg-gray-50 border border-gray-300 rounded-xl p-2 text-gray-900 flex-1 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Classes</option>
            {uniqueClasses.map((cls: string) => (<option key={cls} value={cls}>{cls}</option>))}
          </select>
          <select 
            value={filters.subject} 
            onChange={e => setFilters({ ...filters, subject: e.target.value })} 
            className="bg-gray-50 border border-gray-300 rounded-xl p-2 text-gray-900 flex-1 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Subjects</option>
            {subjects.map((s: string) => (<option key={s} value={s}>{s}</option>))}
          </select>
          <button onClick={() => setFilters({ classGrade: "", subject: "" })} className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-6 py-2 rounded-xl transition shadow-sm">Clear Filters</button>
        </div>

        {isLoading && <div className="text-center py-8"><Loader2 className="animate-spin mx-auto text-blue-600" size={32} /></div>}

       {!isLoading && materials.length === 0 && (
          <div className="bg-white border border-gray-200 rounded-xl text-center text-gray-500 py-12 font-medium">No study materials found for the selected filters.</div>
        )}

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {materials.map((m: any) => (
            <div key={m.id} className="bg-white border border-gray-200 rounded-xl p-5 hover:shadow-md transition">
              <div className="flex items-center gap-2 text-blue-600 mb-3 bg-blue-50 w-max px-3 py-1.5 rounded-lg border border-blue-100">
                {getIcon(m.type)} <span className="text-xs uppercase font-black tracking-widest">{m.type}</span>
              </div>
              <h3 className="font-bold text-lg text-gray-900 leading-tight">{m.title}</h3>
              <p className="text-xs text-gray-500 mb-3 font-bold uppercase tracking-wider mt-1">{m.classGrade} - {m.subject}</p>
              <p className="text-sm text-gray-600 mb-4 line-clamp-2">{m.description}</p>
              <div className="flex items-center gap-2">
                <a href={m.fileUrl || m.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-block bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-4 py-2 rounded-lg text-sm font-bold transition">View Material →</a>
                <RequirePermission permissions={[PERMISSIONS.syllabus.delete]}>
                  <button onClick={() => setMaterialToDelete(m)} title="Delete" className="inline-flex items-center gap-1 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white px-3 py-2 rounded-lg text-sm font-bold transition">
                    <Trash2 size={14} /> Delete
                  </button>
                </RequirePermission>
              </div>
            </div>
          ))}
        </div>
      </div>
      <ConfirmDeleteModal
        isOpen={!!materialToDelete}
        title="Delete study material"
        description="Delete this study material? Students will no longer see it."
        itemName={materialToDelete?.title}
        isDeleting={deleteMutation.isPending}
        onCancel={() => setMaterialToDelete(null)}
        onConfirm={() => materialToDelete && deleteMutation.mutate(materialToDelete.id, {
          onSuccess: () => { showToast("Study material deleted.", "success"); setMaterialToDelete(null); },
          onError: (err: any) => showToast(extractErrorMessage(err, "Could not delete study material."), "error"),
        })}
      />
    </RequirePermission>
  );
}
