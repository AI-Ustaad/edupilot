"use client";
import { useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { Loader2, Plus, CheckCircle, Trash2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { useClasses } from "@/hooks/useClasses";
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { data: settings, isLoading: isSettingsLoading } = useSettings();
  const { data: rawSections = [], isLoading: isClassesLoading } = useClasses();
  const updateMutation = useUpdateSettings();
  
  const [newClass, setNewClass] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [success, setSuccess] = useState("");

  const isLoading = isSettingsLoading && isClassesLoading;

  // Canonical Master Classes unified with /classes and Configuration Dashboard
  const classes = useMemo(() => {
    // 1. Primary: Derive from useClasses() (canonical 30 section matrix)
    if (rawSections && rawSections.length > 0) {
      const classMap = new Map<string, Set<string>>();
      rawSections.forEach((s: any) => {
        const cls = formatClassLabel(s.classGrade || s.name);
        // T8: preserving normalizer — a "Blue" section stays "Blue".
        const sec = normalizeSectionName(s.sectionName || s.section);
        if (cls) {
          if (!classMap.has(cls)) classMap.set(cls, new Set());
          if (sec) classMap.get(cls)!.add(sec);
        }
      });

      if (classMap.size > 0) {
        return Array.from(classMap.entries()).map(([name, secSet]) => ({
          name,
          sections: Array.from(secSet).sort(),
        })).sort((a, b) => {
          const numA = parseInt(a.name.replace(/\D/g, ""), 10) || 0;
          const numB = parseInt(b.name.replace(/\D/g, ""), 10) || 0;
          return numA - numB;
        });
      }
    }

    // 2. Secondary: Fallback to settings.classes
    if (settings?.classes && settings.classes.length > 0) {
      return settings.classes.map((c: any) => ({
        name: formatClassLabel(c.name || c.classGrade),
        sections: c.sections && Array.isArray(c.sections) && c.sections.length > 0
          ? c.sections
          : (settings.sectionNames || ["A"]),
      }));
    }

    // 3. Canonical 10 Classes fallback: Classes 1-10. Sections are the
    // neutral default ["A"] only (T8) — never an invented ["A","B","C"].
    return Array.from({ length: 10 }, (_, i) => ({
      name: `Class ${i + 1}`,
      sections: ["A"],
    }));
  }, [rawSections, settings?.classes, settings?.sectionNames]);

  // T8: true when no tenant section data exists anywhere, so every section
  // list on this page is the neutral default — the UI says so.
  const sectionsAreDefault = rawSections.length === 0 && !(settings?.sectionNames?.length);

  const subjects = settings?.subjects || [];

  const handleAddClass = () => {
    if (!newClass.trim()) return;
    const formatted = formatClassLabel(newClass.trim());
    // T8: a new class gets the tenant's configured sections, else the
    // neutral default ["A"] — never an invented ["A","B","C"].
    const defaultSections = settings?.sectionNames?.length ? settings.sectionNames : ["A"];
    updateMutation.mutate(
      { classes: [...classes, { name: formatted, sections: defaultSections }] },
      { onSuccess: () => { setNewClass(""); setSuccess("Settings updated!"); setTimeout(()=>setSuccess(""), 3000);} }
    );
  };

  const [subjectError, setSubjectError] = useState("");
  // Native window.confirm is auto-cancelled in some browsers/automation,
  // so subject delete silently did nothing (29 Dec live FAIL). Use the
  // shared ConfirmDeleteModal like every other delete in the app.
  const [subjectToDelete, setSubjectToDelete] = useState<string | null>(null);
  const handleDeleteSubject = (name: string) => {
    setSubjectError("");
    // Audit 30 Dec 2026: success toast showed while the chip remained
    // (stale refetch). Remove optimistically (including space/case
    // twins), roll back on error.
    const loose = (v: string) => v.toLowerCase().replace(/\s+/g, "");
    const remaining = subjects.filter((s: string) => loose(s) !== loose(name));
    const previous = queryClient.getQueryData(["settings", tenantId]);
    queryClient.setQueryData(["settings", tenantId], (old: any) =>
      old ? { ...old, subjects: remaining } : old
    );
    updateMutation.mutate(
      { subjects: remaining },
      {
        onSuccess: () => { setSuccess("Subject deleted."); setTimeout(()=>setSuccess(""), 3000); },
        onError: (e: any) => {
          if (previous) queryClient.setQueryData(["settings", tenantId], previous);
          setSubjectError(e?.response?.data?.message || "Could not delete subject — it may be in use.");
        },
        onSettled: () => setSubjectToDelete(null),
      }
    );
  };

  const handleAddSubject = () => {
    if (!newSubject.trim()) return;
    updateMutation.mutate(
      { subjects: [...subjects, newSubject.trim()] },
      { onSuccess: () => { setNewSubject(""); setSuccess("Settings updated!"); setTimeout(()=>setSuccess(""), 3000);} }
    );
  };

  if (isLoading) return <div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  const totalSections = classes.reduce((acc, c) => acc + (c.sections?.length || 0), 0);

  return (
    <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
      <div className="max-w-4xl mx-auto p-6 space-y-8">
        <h1 className="text-2xl font-black text-gray-900">System Configuration</h1>
        {success && <div className="bg-green-50 text-green-700 p-4 rounded-xl flex items-center gap-2 font-bold border border-green-100"><CheckCircle size={20} /> {success}</div>}

        {/* Master Classes */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <div>
              <h2 className="font-bold text-lg text-gray-900">Master Classes</h2>
              <p className="text-xs text-gray-500 font-semibold mt-0.5">
                {classes.length} Classes • {totalSections} Sections Total
                {sectionsAreDefault && " • Showing default section A — configure sections in School Setup"}
              </p>
            </div>
          </div>
          <div className="flex gap-2 mb-4">
            <input placeholder="New class name" value={newClass} onChange={(e) => setNewClass(e.target.value)} className="border border-gray-300 rounded-xl px-4 py-2 flex-1" />
            <button onClick={handleAddClass} className="bg-green-600 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-2"><Plus size={18} /> Add</button>
          </div>
          <ul className="space-y-2">
            {classes.map((c: any) => {
              const secList = c.sections && Array.isArray(c.sections) && c.sections.length > 0
                ? c.sections
                : ["A"];
              return (
                <li key={c.name} className="flex justify-between items-center bg-gray-50 p-3 rounded-xl border border-gray-100">
                  <span className="font-semibold text-gray-900">{c.name}</span>
                  <span className="text-sm text-gray-600 font-medium">
                    {secList.length} sections: {secList.join(", ")}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Subjects */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h2 className="font-bold text-lg mb-4 text-gray-900">Subjects</h2>
          <div className="flex gap-2 mb-4">
            <input placeholder="New subject" value={newSubject} onChange={(e) => setNewSubject(e.target.value)} className="border border-gray-300 rounded-xl px-4 py-2 flex-1" />
            <button onClick={handleAddSubject} className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold">Add Subject</button>
          </div>
          {subjectError && <div className="bg-red-50 text-red-700 p-3 rounded-xl font-bold border border-red-100 mb-3">{subjectError}</div>}
          <div className="flex flex-wrap gap-2">
            {subjects.map((s: string) => (
              <span key={s} className="bg-gray-100 pl-3 pr-1.5 py-1 rounded-full text-sm font-medium text-gray-700 flex items-center gap-1.5">
                {s}
                <button type="button" aria-label={`Delete subject ${s}`} onClick={() => setSubjectToDelete(s)} className="text-red-500 hover:text-red-700">
                  <Trash2 size={14} />
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>
      <ConfirmDeleteModal
        isOpen={!!subjectToDelete}
        title="Delete Subject"
        itemName={subjectToDelete || undefined}
        isDeleting={updateMutation.isPending}
        onConfirm={() => { if (subjectToDelete) handleDeleteSubject(subjectToDelete); }}
        onCancel={() => setSubjectToDelete(null)}
      />
    </RequirePermission>
  );
}
