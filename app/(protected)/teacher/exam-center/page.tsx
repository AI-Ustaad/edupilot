"use client";
import React, { useMemo } from "react";
import Link from "next/link";
import { FileText, Plus, UploadCloud, ArrowRight, Award, PenTool, Timer } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useCurrentAcademicYear } from "@/hooks/useCurrentAcademicYear";
import { formatClassLabel, normalizeSectionName, normalizeTerm } from "@/lib/utils/formatClassLabel";

export default function ExamCenterPage() {
  // T2: the badge shows the tenant's current academic year — never a literal.
  const { academicYear: currentAcademicYear, isLoading: loadingAcademicYear } = useCurrentAcademicYear();
  // Live online exams (LMS #6): exam-mode quizzes, auto-graded into marks.
  const { data: quizzes = [] } = useQuery({
    queryKey: ["quizzes", "exam-center"],
    queryFn: async () => {
      const res = await apiClient.get("/quizzes");
      const data = res.data;
      return safeArray(data?.data || data).filter((q: any) => (q.mode ?? "quiz") === "exam");
    },
    staleTime: 0,
  });
  // T1-followup: term rows come from real stored marks (GET /marks,
  // unfiltered — the marks API accepts calls with no filters), grouped by
  // term + class + section with real subject/student counts. The old code
  // hardcoded three rows, including an invented "1 Student Recorded"
  // claim. A term with no recorded marks has no row; with no marks at all
  // the section below shows an empty state instead of invented rows.
  const { data: allMarks = [] } = useQuery({
    queryKey: ["marks", "exam-center"],
    queryFn: async () => {
      const res = await apiClient.get("/marks");
      const data = res.data;
      return safeArray(data?.data || data);
    },
    staleTime: 0,
  });
  const activeExamTerms = useMemo(() => {
    const groups = new Map<string, {
      term: string; classGrade: string; section: string;
      subjects: Set<string>; students: Set<string>;
    }>();
    for (const m of allMarks as any[]) {
      const term = normalizeTerm(m.term || m.examType);
      const classGrade = formatClassLabel(m.classGrade || m.className || "");
      const section = normalizeSectionName(m.section || m.sectionName || "");
      if (!term || !classGrade || !section) continue;
      const key = `${term}||${classGrade}||${section}`;
      let group = groups.get(key);
      if (!group) {
        group = { term, classGrade, section, subjects: new Set(), students: new Set() };
        groups.set(key, group);
      }
      if (m.subject) group.subjects.add(String(m.subject));
      const studentKey = m.studentId || m.rollNumber || m.studentName;
      if (studentKey) group.students.add(String(studentKey));
    }
    return [...groups.values()].map((g) => ({
      term: g.term,
      classGrade: g.classGrade,
      section: g.section,
      status: "Marks Entered",
      count: `${g.subjects.size} Subject${g.subjects.size === 1 ? "" : "s"} • ${g.students.size} Student${g.students.size === 1 ? "" : "s"} Recorded`,
    }));
  }, [allMarks]);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <FileText className="text-blue-600" /> Exam Center
          </h1>
          <p className="text-sm text-gray-500 mt-1">Manage examinations, question papers, and link directly to marks entry.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/marks"
            className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm"
          >
            <PenTool size={16} /> Enter Marks
          </Link>
          <Link
            href="/result"
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm"
          >
            <Award size={16} /> View Results
          </Link>
        </div>
      </div>

      <RequirePermission permissions={[PERMISSIONS.exams.create]}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Link href="/marks" className="bg-white border border-gray-200 rounded-2xl p-8 text-center shadow-sm hover:shadow-md transition cursor-pointer group block">
            <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform">
              <Plus size={32} />
            </div>
            <h2 className="text-lg font-bold text-gray-900">Enter Exam Marks</h2>
            <p className="text-gray-500 text-sm mt-2">Open the marks entry portal to record subject scores.</p>
          </Link>

          <Link href="/exams" className="bg-white border border-gray-200 rounded-2xl p-8 text-center shadow-sm hover:shadow-md transition cursor-pointer group block">
            <div className="w-16 h-16 bg-green-50 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform">
              <UploadCloud size={32} />
            </div>
            <h2 className="text-lg font-bold text-gray-900">Exams & Assessment Ledger</h2>
            <p className="text-gray-500 text-sm mt-2">View smart assessment ledgers and publish results.</p>
          </Link>
        </div>
      </RequirePermission>

      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm mt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-800 flex items-center gap-2"><Timer size={18} className="text-indigo-600" /> Online Exams (Timed, Auto-Graded)</h2>
          <Link href="/teacher/quizzes" className="text-xs font-bold text-blue-600 hover:text-blue-700">Create Exam →</Link>
        </div>
        {quizzes.length === 0 ? (
          <p className="text-sm text-gray-400 font-medium">No online exams yet. Create one from Teacher → Quizzes by choosing “Exam” mode with a duration.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {quizzes.map((q: any) => (
              <div key={q.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    {q.title}
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Exam</span>
                  </h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {q.classGrade} - {q.section} • {q.subject || "—"} • {q.durationMinutes ?? "—"} min • {q.totalMarks ?? (q.questions?.length || 0)} marks • {q.term || "Final Exams"}
                  </p>
                </div>
                <Link href={`/teacher/quizzes/results?quizId=${q.id}`} className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 transition">
                  View Results <ArrowRight size={14} />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm mt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-800">Active Examination Terms & Ledgers</h2>
          <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-full">
            Academic Year {loadingAcademicYear ? "…" : currentAcademicYear?.name ?? "…"}
          </span>
        </div>
        {activeExamTerms.length === 0 ? (
          <p className="text-sm text-gray-400 font-medium py-2">No examination terms with recorded marks yet. Enter marks from Marks Entry and they will appear here.</p>
        ) : (
        <div className="divide-y divide-gray-100">
          {activeExamTerms.map((exam, idx) => (
            <div key={idx} className="py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-gray-900 flex items-center gap-2">
                  {exam.term} <span className="text-xs font-normal text-gray-500">({exam.classGrade} - Section {exam.section})</span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">{exam.count}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  exam.status === "Marks Entered" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                  exam.status === "Scheduled" ? "bg-blue-50 text-blue-700 border border-blue-200" :
                  "bg-gray-100 text-gray-600"
                }`}>
                  {exam.status}
                </span>
                <Link
                  href={`/exams?class=${encodeURIComponent(exam.classGrade)}&section=${encodeURIComponent(exam.section)}&term=${encodeURIComponent(exam.term)}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 transition"
                >
                  View Ledger <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}
