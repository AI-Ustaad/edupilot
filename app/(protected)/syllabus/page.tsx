"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, BookOpen, FileText, Video, ExternalLink } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";
import { useSyllabus } from "@/hooks/useSyllabus";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";

function StudentSyllabusContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Filters initialise from the URL (?class=&subject=) so a reload,
  // a shared link, or navigating away and back restores exactly the
  // same view instead of resetting to "All".
  const [filterClass, setFilterClass] = useState(() => searchParams.get("class") || "");
  const [filterSubject, setFilterSubject] = useState(() => searchParams.get("subject") || "");

  // Keep state in step with the URL on back/forward navigation.
  const urlClass = searchParams.get("class") || "";
  const urlSubject = searchParams.get("subject") || "";
  useEffect(() => {
    setFilterClass((prev) => (prev === urlClass ? prev : urlClass));
    setFilterSubject((prev) => (prev === urlSubject ? prev : urlSubject));
  }, [urlClass, urlSubject]);

  const { data: classesData = [], isLoading: classesLoading } = useClasses();
  const { data: settings, isLoading: settingsLoading } = useSettings();
  const uniqueClasses = useMemo(() => extractUniqueClasses(classesData), [classesData]);

  const { data: materials = [], isLoading } = useSyllabus(filterClass);

  // Subject options come from the school's configured subjects, plus
  // any subject actually present in the loaded materials, plus the
  // currently selected value — so the subject select is always
  // rendered with a stable option list and the active selection can
  // never vanish while settings/materials are still loading.
  const subjectOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of settings?.subjects || []) {
      const name = typeof s === "string" ? s : (s as any)?.name;
      if (name) names.add(name);
    }
    for (const m of materials) {
      if (m?.subject) names.add(m.subject);
    }
    if (filterSubject) names.add(filterSubject);
    return Array.from(names);
  }, [settings?.subjects, materials, filterSubject]);

  const classOptions = useMemo(() => {
    if (filterClass && !uniqueClasses.includes(filterClass)) {
      return [filterClass, ...uniqueClasses];
    }
    return uniqueClasses;
  }, [uniqueClasses, filterClass]);

  const visibleMaterials = useMemo(() => {
    if (!filterSubject) return materials;
    const wanted = filterSubject.trim().toLowerCase();
    return materials.filter(
      (m: any) => (m.subject || "").trim().toLowerCase() === wanted,
    );
  }, [materials, filterSubject]);

  const updateFilters = (nextClass: string, nextSubject: string) => {
    setFilterClass(nextClass);
    setFilterSubject(nextSubject);
    const params = new URLSearchParams(searchParams.toString());
    if (nextClass) params.set("class", nextClass);
    else params.delete("class");
    if (nextSubject) params.set("subject", nextSubject);
    else params.delete("subject");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const filtersLoading = classesLoading || settingsLoading || isLoading;

  const getIcon = (type: string) => {
    if (type === "pdf") return <FileText size={18} />;
    if (type === "video") return <Video size={18} />;
    return <ExternalLink size={18} />;
  };

  return (
    <RequirePermission permissions={["videoLectures.view" as any]}>
      <div className="p-6 max-w-6xl mx-auto">
        <h1 className="text-2xl font-black text-gray-900 mb-6 flex items-center gap-2"><BookOpen className="text-blue-600" /> Course Syllabus</h1>

        {/* Both selects are always rendered (disabled while loading,
            never unmounted) so the filter bar never appears, vanishes,
            or changes shape between first load and return visits. */}
        <div className="bg-white border border-gray-200 shadow-sm p-4 mb-6 flex flex-wrap gap-4 rounded-xl">
          <select
            aria-label="Filter by class"
            value={filterClass}
            onChange={e => updateFilters(e.target.value, filterSubject)}
            disabled={filtersLoading}
            className="bg-gray-50 border border-gray-300 rounded-xl p-2 text-gray-900 flex-1 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          >
            <option value="">All Classes</option>
            {classOptions.map((cls: string) => (<option key={cls} value={cls}>{cls}</option>))}
          </select>
          <select
            aria-label="Filter by subject"
            value={filterSubject}
            onChange={e => updateFilters(filterClass, e.target.value)}
            disabled={filtersLoading}
            className="bg-gray-50 border border-gray-300 rounded-xl p-2 text-gray-900 flex-1 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          >
            <option value="">All Subjects</option>
            {subjectOptions.map((subject: string) => (<option key={subject} value={subject}>{subject}</option>))}
          </select>
        </div>

        {isLoading && <div className="text-center py-8"><Loader2 className="animate-spin mx-auto text-blue-600" size={32} /></div>}

        {!isLoading && visibleMaterials.length === 0 && (
          <div className="bg-white border border-gray-200 rounded-xl text-center text-gray-500 py-12 font-medium">No syllabus materials found.</div>
        )}

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleMaterials.map((m: any) => (
            <div key={m.id} className="bg-white border border-gray-200 rounded-xl p-5 hover:shadow-md transition">
              <div className="flex items-center gap-2 text-blue-600 mb-3 bg-blue-50 w-max px-3 py-1.5 rounded-lg border border-blue-100">
                {getIcon(m.type)} <span className="text-xs uppercase font-black tracking-widest">{m.type}</span>
              </div>
              <h3 className="font-bold text-lg text-gray-900 leading-tight">{m.title}</h3>
              <p className="text-xs text-gray-500 mb-3 font-bold uppercase tracking-wider mt-1">{m.classGrade} - {m.subject}</p>
              <p className="text-sm text-gray-600 mb-4 line-clamp-2">{m.description}</p>
              <a href={m.fileUrl || m.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-block bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-4 py-2 rounded-lg text-sm font-bold transition">View Material →</a>
            </div>
          ))}
        </div>
      </div>
    </RequirePermission>
  );
}

export default function StudentSyllabusPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 max-w-6xl mx-auto">
          <h1 className="text-2xl font-black text-gray-900 mb-6 flex items-center gap-2"><BookOpen className="text-blue-600" /> Course Syllabus</h1>
          <div className="bg-white border border-gray-200 shadow-sm p-4 mb-6 flex flex-wrap gap-4 rounded-xl" aria-hidden="true">
            <div className="bg-gray-100 rounded-xl p-2 flex-1 h-10 animate-pulse motion-reduce:animate-none" />
            <div className="bg-gray-100 rounded-xl p-2 flex-1 h-10 animate-pulse motion-reduce:animate-none" />
          </div>
          <div className="text-center py-8"><Loader2 className="animate-spin mx-auto text-blue-600" size={32} /></div>
        </div>
      }
    >
      <StudentSyllabusContent />
    </Suspense>
  );
}
