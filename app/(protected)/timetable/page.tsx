"use client";
import { useState, useMemo } from "react";
import Link from "next/link";
import { Clock, AlertCircle, Video, Trash2, Loader2, Plus, Filter, Sparkles } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";

// 🚀 Layered Architecture Hooks
import { useClasses } from "@/hooks/useClasses";
import { useSections } from "@/hooks/useSections";
import { useSettings } from "@/hooks/useSettings";
import { useStaff } from "@/hooks/useStaff";
import { useTimetable, useCreateTimetableEntry, useDeleteTimetableEntry } from "@/hooks/useTimetable";
import { TableSkeleton } from "@/components/Skeletons";
import { formatClassLabel, normalizeSectionName, extractUniqueClasses } from "@/lib/utils/formatClassLabel";

const FALLBACK_SUBJECTS = [
  "English", 
  "Mathematics", 
  "Science", 
  "Urdu", 
  "Islamiat", 
  "Pakistan Studies", 
  "Computer Science", 
  "Physics", 
  "Chemistry", 
  "Biology"
];

export default function TimetablePage() {
  const [form, setForm] = useState({ day: "", period: "", subject: "", classGrade: "", section: "A", teacher: "", meetingLink: "" });
  const [filterClass, setFilterClass] = useState("all");
  const [filterSection, setFilterSection] = useState("all");

  // 1. Fetch Live Data
  const { data: classes = [] } = useClasses();
  const { data: settings } = useSettings();
  const { data: staffData = [] } = useStaff();
  const staffList: any[] = Array.isArray(staffData) ? staffData : [];

  // Fallback subjects
  const subjects = useMemo(() => {
    if (settings?.subjects && Array.isArray(settings.subjects) && settings.subjects.length > 0) {
      return settings.subjects;
    }
    return FALLBACK_SUBJECTS;
  }, [settings?.subjects]);

  // Unique classes (canonical deduplication 1..10 in natural order)
  const uniqueClasses = useMemo(() => {
    const extracted = extractUniqueClasses(classes);
    if (extracted.length > 0) return extracted;
    return ["Class 1", "Class 2", "Class 3", "Class 4", "Class 5", "Class 6", "Class 7", "Class 8", "Class 9", "Class 10"];
  }, [classes]);

  // T8: sections come from the tenant's sections collection (for the
  // selected class) or the published config — never the literal
  // ["A","B","C"]. sectionsAreDefault is true only when the tenant has no
  // section data at all, in which case the UI shows the neutral default.
  const { sections: availableSections, isDefault: sectionsAreDefault } = useSections(form.classGrade || undefined);

  // T8: filter options are the tenant's sections (all classes), not a
  // hardcoded A/B/C list.
  const { sections: filterSections } = useSections();

  // Teachers list from staff
  const teachers = useMemo(() => {
    return staffList.map((s: any) => s.fullName || s.name || s.personal?.fullName).filter(Boolean);
  }, [staffList]);
  
  const { data: entries = [], isLoading, error } = useTimetable();
  const createMutation = useCreateTimetableEntry();
  const deleteMutation = useDeleteTimetableEntry();

  const filteredEntries = useMemo(() => {
    return entries.filter((e: any) => {
      if (filterClass !== "all" && formatClassLabel(e.classGrade || e.class) !== formatClassLabel(filterClass)) {
        return false;
      }
      // T8: compare with the preserving normalizer so custom names
      // ("Blue") match instead of being reduced to a single letter.
      if (filterSection !== "all" && normalizeSectionName(e.section) !== normalizeSectionName(filterSection)) {
        return false;
      }
      return true;
    });
  }, [entries, filterClass, filterSection]);

  const addEntry = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form, {
      onSuccess: () => setForm({ day: "", period: "", subject: "", classGrade: "", section: "A", teacher: "", meetingLink: "" })
    });
  };

  if (isLoading) return <div className="p-6"><TableSkeleton rows={5} cols={6} /></div>;
  
  if (error) return (
    <div className="flex h-96 items-center justify-center">
      <div className="bg-white border border-gray-200 rounded-xl p-6 text-center">
        <AlertCircle className="mx-auto text-red-500 mb-4" size={40} />
        <p className="text-gray-900 font-medium">Failed to load timetable.</p>
      </div>
    </div>
  );

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <Clock className="text-blue-600" /> Time Table
        </h1>
        <Link
          href="/ai-timetable"
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl text-sm font-bold transition shadow-sm w-fit"
        >
          <Sparkles size={16} /> AI Timetable Generator
        </Link>
      </div>

      <RequirePermission permissions={["timetable.create"]}>
        <div className="bg-white border border-gray-200 rounded-2xl p-6 mb-8 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-4">Add Entry</h2>
          <form onSubmit={addEntry} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <select value={form.day} onChange={e => setForm({...form, day: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" required>
              <option value="">Select Day</option>
              {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <input placeholder="Period (e.g., 1st Period, 9:00 AM)" value={form.period} onChange={e => setForm({...form, period: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" required />
            <select value={form.subject} onChange={e => setForm({...form, subject: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" required>
              <option value="">Select Subject</option>
              {subjects.map((s: string) => <option key={s} value={s}>{s}</option>)}
            </select>
            
            <select value={form.classGrade} onChange={e => setForm({...form, classGrade: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" required>
              <option value="">Select Class</option>
              {uniqueClasses.map((clsName: string) => <option key={clsName} value={clsName}>{formatClassLabel(clsName)}</option>)}
            </select>

            <select 
              value={form.section} 
              onChange={e => setForm({...form, section: e.target.value})} 
              className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="">Select Section</option>
              {availableSections.map((sec: string) => <option key={sec} value={sec}>Section {sec}</option>)}
            </select>
            {sectionsAreDefault && (
              <p className="text-xs text-gray-500 col-span-full">Showing default section A — configure sections in School Setup.</p>
            )}

            {/* Teacher: select from staff or enter custom */}
            {teachers.length > 0 ? (
              <select 
                value={form.teacher} 
                onChange={e => setForm({...form, teacher: e.target.value})} 
                className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" 
                required
              >
                <option value="">Select Teacher</option>
                {teachers.map((t: string) => <option key={t} value={t}>{t}</option>)}
              </select>
            ) : (
              <input placeholder="Teacher Name" value={form.teacher} onChange={e => setForm({...form, teacher: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" required />
            )}

            <input placeholder="Meeting Link (optional)" value={form.meetingLink} onChange={e => setForm({...form, meetingLink: e.target.value})} className="bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" />
            
            <button type="submit" disabled={createMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold col-span-full transition disabled:opacity-50 flex items-center justify-center gap-2">
              {createMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : null}
              Add Entry
            </button>
          </form>
        </div>
      </RequirePermission>

      <div className="bg-white border border-gray-200 rounded-2xl p-4 mb-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Filter size={18} className="text-gray-500" />
          <span className="font-bold text-sm text-gray-700">Filter Timetable:</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="border border-gray-300 rounded-xl px-3 py-2 text-sm bg-gray-50 font-medium outline-none"
          >
            <option value="all">All Classes</option>
            {uniqueClasses.map((cls: string) => (
              <option key={cls} value={cls}>{formatClassLabel(cls)}</option>
            ))}
          </select>
          <select
            value={filterSection}
            onChange={(e) => setFilterSection(e.target.value)}
            className="border border-gray-300 rounded-xl px-3 py-2 text-sm bg-gray-50 font-medium outline-none"
          >
            <option value="all">All Sections</option>
            {filterSections.map((sec: string) => <option key={sec} value={sec}>Section {sec}</option>)}
          </select>
          {(filterClass !== "all" || filterSection !== "all") && (
            <button
              onClick={() => { setFilterClass("all"); setFilterSection("all"); }}
              className="text-xs text-blue-600 hover:underline font-bold"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                <th className="p-4 text-gray-600 font-bold">Day</th>
                <th className="p-4 text-gray-600 font-bold">Period</th>
                <th className="p-4 text-gray-600 font-bold">Subject</th>
                <th className="p-4 text-gray-600 font-bold">Class</th>
                <th className="p-4 text-gray-600 font-bold">Section</th>
                <th className="p-4 text-gray-600 font-bold">Teacher</th>
                <th className="p-4 text-gray-600 font-bold">Meeting</th>
                <th className="p-4 text-gray-600 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredEntries.length === 0 ? <tr><td colSpan={8} className="p-6 text-center text-gray-400 font-medium">No entries found matching filters.</td></tr> :
              filteredEntries.map((e: any) => (
                <tr key={e.id} className="hover:bg-gray-50 transition-colors">
                  <td className="p-4 font-bold text-gray-900">{e.day}</td>
                  <td className="p-4 font-medium text-gray-700">{e.period}</td>
                  <td className="p-4 text-gray-700">{e.subject}</td>
                  <td className="p-4 font-medium text-blue-600">{formatClassLabel(e.classGrade || e.class)}</td>
                  <td className="p-4 font-bold text-gray-800">{normalizeSectionName(e.section) || "A"}</td>
                  <td className="p-4 text-gray-700">{e.teacher}</td>
                  <td className="p-4">
                    {e.meetingLink ? <a href={e.meetingLink} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:bg-blue-50 px-3 py-1.5 rounded-lg inline-flex items-center gap-1 text-sm font-bold transition"><Video size={16} /> Join</a> : <span className="text-gray-400">—</span>}
                  </td>
                  <td className="p-4 text-right">
                    <button 
                      onClick={() => deleteMutation.mutate(e.id)} 
                      className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition disabled:opacity-50"
                      disabled={deleteMutation.isPending && deleteMutation.variables === e.id}
                    >
                      {deleteMutation.isPending && deleteMutation.variables === e.id ? <Loader2 size={16} className="animate-spin"/> : <Trash2 size={16}/>}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
