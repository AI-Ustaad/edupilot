"use client";
import { useState, useMemo, useEffect } from "react";
import { Users, ArrowUpRight, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useStudents } from "@/hooks/useStudents";
import { useClasses } from "@/hooks/useClasses";
import { useSections } from "@/hooks/useSections";
import { useCurrentAcademicYear } from "@/hooks/useCurrentAcademicYear";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { formatClassLabel, extractUniqueClasses, sectionsMatch, looseNameKey } from "@/lib/utils/formatClassLabel";
import { deriveAcademicYearName } from "@/lib/utils/academic-year";
import { resolveSectionDisplayName } from "@/lib/utils/sections";

const CANONICAL_CLASSES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

export default function PromoteStudentsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  // T2: the year promoted into comes from the tenant's current academic year
  // (record, else derived) — never a literal default.
  const { academicYear: currentAcademicYear } = useCurrentAcademicYear();
  const activeYearName = currentAcademicYear?.name ?? "";

  // Form state - unified canonical active academic year
  const [fromClass, setFromClass] = useState("");
  const [fromSection, setFromSection] = useState("");
  const [toClass, setToClass] = useState("");
  const [toSection, setToSection] = useState("A");
  const [academicYear, setAcademicYear] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{ promoted: number; errors: string[] } | null>(null);

  // T8: sections come from the tenant's sections collection (for the
  // selected class) or the published config — never a literal list.
  // sectionsAreDefault is true only when the tenant has no section data.
  const { sections: fromSections, isDefault: fromSectionsAreDefault } = useSections(fromClass || undefined);
  const { sections: toSections, isDefault: toSectionsAreDefault } = useSections(toClass || undefined);

  // Keep the target section valid for the tenant: the initial "A" is not
  // a real section for a tenant whose sections are e.g. ["Blue","Red"].
  useEffect(() => {
    if (toSections.length > 0 && !toSections.includes(toSection)) {
      setToSection(toSections[0]);
    }
  }, [toSections, toSection]);

  useEffect(() => {
    if (activeYearName) {
      setAcademicYear(activeYearName);
    }
  }, [activeYearName]);

  // Fetch classes & students
  const { data: classesData = [] } = useClasses();
  const { data: studentsData, isLoading } = useStudents();
  const students: any[] = Array.isArray(studentsData) ? studentsData : [];

  const normClass = (c: any) => looseNameKey(String(c || "").replace(/^Class\s*/i, ""));

  // Audit 27 Dec 2026: custom/test classes (e.g. TEST Class) were
  // filtered out, so their students could never be promoted. Numeric
  // classes keep canonical "1".."10" values; custom class labels are
  // appended as-is.
  const availableClasses = useMemo(() => {
    // Union sections-collection classes with classes students actually
    // carry, so a class with students is always selectable.
    const extracted = extractUniqueClasses([
      ...classesData,
      ...students.map((s: any) => ({ classGrade: s.classGrade || s.class })),
    ]);
    const numeric = new Set<string>();
    const custom: string[] = [];
    for (const c of extracted) {
      const digits = c.replace(/\D/g, "");
      const num = parseInt(digits, 10);
      const isCanonical = /^Class\s*\d+$/i.test(c.trim()) && num >= 1 && num <= 10;
      if (isCanonical) numeric.add(String(num));
      else if (c.trim()) custom.push(c.trim());
    }
    const ordered = [...numeric].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    return ordered.length > 0 || custom.length > 0
      ? [...ordered, ...custom.sort((a, b) => a.localeCompare(b))]
      : CANONICAL_CLASSES;
  }, [classesData, students]);

  // Filter students by fromClass and fromSection (normalized and sorted numerically by roll number)
  const eligibleStudents = useMemo(() => {
    if (!fromClass) return [];
    const target = normClass(fromClass);
    return students
      .filter(s => {
        if (normClass(s.classGrade || s.class) !== target) return false;
        if (String(s.status || "active").trim().toLowerCase() !== "active" || s.deleted) return false;
        if (fromSection && fromSection !== "ALL") {
          if (!sectionsMatch(s.section, fromSection)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rollA = Number(String(a.rollNumber || "").replace(/\D/g, "")) || 0;
        const rollB = Number(String(b.rollNumber || "").replace(/\D/g, "")) || 0;
        return rollA - rollB;
      });
  }, [students, fromClass, fromSection]);

  // Promotion mutation
  const promoteMutation = useMutation({
    mutationFn: async (data: { studentIds: string[]; newClassGrade: string; newSection: string; academicYear: string }) => {
      const res = await apiClient.post("/students/promote", data);
      return res.data as { promoted: number; errors: string[] };
    },
    onSuccess: (data) => {
      setResult(data);
      showToast(`Successfully promoted ${data.promoted} students!`, "success");
      queryClient.invalidateQueries({ queryKey: ["students"] });
      setSelectedIds(new Set());
    },
    onError: () => {
      showToast("Failed to promote students.", "error");
    },
  });

  // Toggle selection
  const toggleAll = () => {
    if (selectedIds.size === eligibleStudents.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleStudents.map(s => s.id)));
    }
  };

  const toggleStudent = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedIds(next);
  };

  const handlePromote = () => {
    if (selectedIds.size === 0) {
      showToast("Select at least one student to promote.", "error");
      return;
    }
    if (!toClass) {
      showToast("Select target class.", "error");
      return;
    }
    if (!confirm(`Promote ${selectedIds.size} students to ${formatClassLabel(toClass)} Section ${toSection}?`)) return;
    promoteMutation.mutate({
      studentIds: Array.from(selectedIds),
      newClassGrade: formatClassLabel(toClass),
      newSection: toSection,
      academicYear,
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <ArrowUpRight className="text-blue-600" size={28} /> Promote Students
      </h1>

      {/* Promotion Config */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
        <h2 className="font-bold text-gray-800">Promotion Configuration</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">From Class</label>
            <select value={fromClass} onChange={e => { setFromClass(e.target.value); setSelectedIds(new Set()); setResult(null); }} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="">Select class</option>
              {availableClasses.map(c => <option key={c} value={c}>{formatClassLabel(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">From Section</label>
            <select value={fromSection} onChange={e => { setFromSection(e.target.value); setSelectedIds(new Set()); setResult(null); }} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="">All Sections</option>
              {fromSections.map(s => <option key={s} value={s}>Section {s}</option>)}
            </select>
            {fromSectionsAreDefault && <p className="text-[11px] text-gray-500 mt-1">Default section — configure sections in School Setup.</p>}
          </div>
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">To Class</label>
            <select value={toClass} onChange={e => setToClass(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="">Select class</option>
              {availableClasses.map(c => <option key={c} value={c}>{formatClassLabel(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">To Section</label>
            <select value={toSection} onChange={e => setToSection(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
              {toSections.map(s => <option key={s} value={s}>Section {s}</option>)}
            </select>
            {toSectionsAreDefault && <p className="text-[11px] text-gray-500 mt-1">Default section — configure sections in School Setup.</p>}
          </div>
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">Academic Year</label>
            <input type="text" value={academicYear} onChange={e => setAcademicYear(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder={deriveAcademicYearName(new Date())} />
          </div>
        </div>
      </div>

      {/* Confirmation Summary Banner */}
      {selectedIds.size > 0 && toClass && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse"></span>
              <p className="font-black text-blue-900 text-base">
                Ready to Promote {selectedIds.size} Student{selectedIds.size !== 1 ? "s" : ""}
              </p>
            </div>
            <p className="text-sm text-blue-700 mt-1">
              Source: <span className="font-bold">{formatClassLabel(fromClass)} {fromSection ? `(Section ${fromSection})` : "(All Sections)"}</span>
              {" → "}
              Target: <span className="font-bold">{formatClassLabel(toClass)} (Section {toSection})</span>
              {" • "}
              Academic Session: <span className="font-bold">{academicYear}</span>
            </p>
          </div>
          <div className="text-xs bg-white text-blue-700 px-3 py-1.5 rounded-lg border border-blue-200 font-bold shadow-xs">
            {selectedIds.size} of {eligibleStudents.length} Selected
          </div>
        </div>
      )}

      {/* Student Selection */}
      {fromClass && (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-gray-800">Eligible Students ({eligibleStudents.length})</h3>
              <p className="text-sm text-gray-500">
                {formatClassLabel(fromClass)} {fromSection ? `• Section ${fromSection}` : "• All Sections"} - Active students
              </p>
            </div>
            {eligibleStudents.length > 0 && (
              <button onClick={toggleAll} className="text-sm text-blue-600 font-bold hover:underline">
                {selectedIds.size === eligibleStudents.length ? "Deselect All" : "Select All"}
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="p-8 text-center"><Loader2 className="animate-spin mx-auto text-blue-600" /></div>
          ) : eligibleStudents.length === 0 ? (
            <div className="p-8 text-center text-gray-400">
              <Users className="mx-auto mb-2 text-gray-300" size={32} />
              <p>No active students found in {formatClassLabel(fromClass)} {fromSection ? `Section ${fromSection}` : ""}</p>
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-100 sticky top-0">
                  <tr>
                    <th className="p-3 w-10"></th>
                    <th className="p-3 text-left font-bold text-gray-500 text-xs uppercase">Name</th>
                    <th className="p-3 text-left font-bold text-gray-500 text-xs uppercase">Roll No</th>
                    <th className="p-3 text-left font-bold text-gray-500 text-xs uppercase">Section</th>
                    <th className="p-3 text-left font-bold text-gray-500 text-xs uppercase">Father Name</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {eligibleStudents.map(s => (
                    <tr key={s.id} className={`hover:bg-gray-50 cursor-pointer ${selectedIds.has(s.id) ? "bg-blue-50" : ""}`} onClick={() => toggleStudent(s.id)}>
                      <td className="p-3">
                        <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggleStudent(s.id)} className="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                      </td>
                      <td className="p-3 font-medium text-gray-800">{s.fullName}</td>
                      <td className="p-3 text-gray-600 font-bold">{s.rollNumber}</td>
                      <td className="p-3 text-gray-600 font-semibold">{resolveSectionDisplayName(s.section, [...fromSections, ...toSections]) || "A"}</td>
                      <td className="p-3 text-gray-600">{s.fatherName || "N/A"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Action + Result */}
      <div className="space-y-4">
        <RequirePermission permissions={[PERMISSIONS.students.update]}>
          <button
            onClick={handlePromote}
            disabled={promoteMutation.isPending || selectedIds.size === 0 || !toClass}
            className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-4 rounded-xl flex items-center justify-center gap-2 font-black shadow-md transition disabled:opacity-50 text-lg w-full md:w-auto"
          >
            {promoteMutation.isPending ? <Loader2 className="animate-spin" size={24} /> : <ArrowUpRight size={24} />}
            {promoteMutation.isPending ? "Processing..." : `Promote ${selectedIds.size} Student${selectedIds.size !== 1 ? "s" : ""}`}
          </button>
        </RequirePermission>

        {result && (
          <div className={`rounded-xl p-4 border ${result.errors.length > 0 ? "bg-yellow-50 border-yellow-200" : "bg-green-50 border-green-200"}`}>
            <div className="flex items-center gap-2 mb-2">
              {result.errors.length === 0 ? <CheckCircle2 className="text-green-600" size={18} /> : <AlertCircle className="text-yellow-600" size={18} />}
              <p className="font-bold text-gray-800">Promotion Complete</p>
            </div>
            <p className="text-sm text-gray-600">Successfully promoted {result.promoted} students.</p>
            {result.errors.length > 0 && (
              <div className="mt-2">
                <p className="text-sm text-red-600 font-medium">{result.errors.length} errors:</p>
                <ul className="text-xs text-red-500 mt-1 space-y-1">
                  {result.errors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
