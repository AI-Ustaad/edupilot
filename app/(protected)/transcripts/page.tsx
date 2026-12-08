"use client";
import { useState } from "react";
import { Suspense } from "react";
import { Loader2, AlertCircle, Users, Award, FileText, Download, Search, CreditCard, GraduationCap } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useStudentDirectory } from "@/hooks/useStudents";
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

const EXAM_TERMS = ["1st Term", "2nd Term", "Final Exams"];

async function downloadPdf(url: string, filename: string) {
  const res = await apiClient.get(url, { responseType: "blob" });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
}

function TranscriptsContent() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [term, setTerm] = useState("");
  const [examTerm, setExamTerm] = useState("Final Exams");
  const [bulkClass, setBulkClass] = useState("Class 10");
  const [bulkSection, setBulkSection] = useState("A");

  const { data: directory, isLoading: studentsLoading } = useStudentDirectory(
    search ? { search, limit: 20 } : { limit: 20 }
  );
  const students = directory?.data || [];

  const { data: transcript, isLoading: transcriptLoading } = useQuery({
    queryKey: ["transcripts", tenantId, selectedId, term],
    queryFn: async () => {
      const params = new URLSearchParams({ studentId: selectedId });
      if (term) params.set("term", term);
      const res = await apiClient.get(`/transcripts?${params.toString()}`);
      return res?.data?.data ?? res?.data ?? null;
    },
    enabled: !!selectedId && !!tenantId && tenantId !== "unknown",
  });

  const selectedStudent = students.find((s: any) => s.id === selectedId) || transcript?.student;

  const handleDownload = async (url: string, filename: string, label: string) => {
    try {
      await downloadPdf(url, filename);
      showToast(`${label} downloaded.`, "success");
    } catch {
      showToast(`Failed to download ${label}.`, "error");
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <GraduationCap className="text-blue-600" /> Transcripts, Certificates &amp; ID Cards
      </h1>
      <p className="text-sm text-gray-500">
        GPA scale (international 4.0 standard): A+ 4.0, A 4.0, B 3.0, C 2.0, D 1.0, F 0.0.
        Transcripts are read-only and never change marks.
      </p>

      <div className="bg-white border rounded-2xl shadow-sm p-4 space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search students by name or roll no…"
              className="w-full border rounded-xl pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <select value={term} onChange={(e) => setTerm(e.target.value)} className="border rounded-xl px-3 py-2 text-sm">
            <option value="">All terms</option>
            {EXAM_TERMS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        {studentsLoading ? (
          <div className="flex justify-center py-6"><Loader2 className="animate-spin text-blue-600" size={24} /></div>
        ) : students.length === 0 ? (
          <p className="text-center text-gray-400 py-6 flex items-center justify-center gap-2">
            <Users size={20} /> No students found.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2">
            {students.map((s: any) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`text-left border rounded-xl px-3 py-2 text-sm ${selectedId === s.id ? "border-blue-500 bg-blue-50" : "hover:bg-gray-50"}`}
              >
                <span className="font-bold text-gray-900">{s.fullName || s.name}</span>
                <span className="text-gray-500"> — {s.classGrade || "—"} {s.section || ""} · Roll {s.rollNumber ?? "—"}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {selectedId && (
        <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b flex flex-wrap items-center gap-3">
            <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
              <Award className="text-blue-600" size={20} />
            </div>
            <div className="flex-1">
              <h2 className="font-black text-gray-900">{transcript?.student?.fullName || selectedStudent?.fullName || "…"}</h2>
              <p className="text-xs text-gray-500 font-bold uppercase">
                {transcript?.student?.classGrade || selectedStudent?.classGrade || "—"} · Roll {transcript?.student?.rollNumber ?? selectedStudent?.rollNumber ?? "—"}
                {transcript && (
                  <> · Overall {transcript.overallPercentage}% ({transcript.overallGrade}) · GPA {transcript.cumulativeGpa !== null ? transcript.cumulativeGpa.toFixed(2) : "—"} · {transcript.passed ? "PASS" : "FAIL"}</>
                )}
              </p>
            </div>
          </div>

          {transcriptLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-blue-600" size={28} /></div>
          ) : !transcript ? (
            <p className="p-6 text-gray-400 text-center flex items-center justify-center gap-2"><AlertCircle size={18} /> Failed to load transcript.</p>
          ) : transcript.terms.length === 0 ? (
            <p className="p-6 text-gray-400 text-center">No marks recorded for this student yet.</p>
          ) : (
            transcript.terms.map((block: any) => (
              <div key={block.term} className="border-b last:border-b-0">
                <div className="px-4 py-2 bg-gray-50 font-bold text-sm text-gray-800 flex justify-between">
                  <span>{block.term}</span>
                  <span>{block.totalObtained}/{block.totalMax} · {block.percentage}% ({block.grade}) · GPA {block.gpa !== null ? block.gpa.toFixed(2) : "—"}</span>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 uppercase text-xs">
                      <th className="p-3 pl-4">Subject</th>
                      <th className="p-3 text-center">Marks</th>
                      <th className="p-3 text-center">Grade</th>
                      <th className="p-3 text-center">Grade Point</th>
                    </tr>
                  </thead>
                  <tbody>
                    {block.subjects.map((row: any, i: number) => (
                      <tr key={i} className="border-t">
                        <td className="p-3 pl-4">{row.subject}</td>
                        <td className="p-3 text-center font-bold">{row.marksObtained} / {row.totalMarks}</td>
                        <td className="p-3 text-center"><span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700">{row.grade}</span></td>
                        <td className="p-3 text-center">{row.gradePoint !== null ? row.gradePoint.toFixed(1) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}

          <div className="p-4 flex flex-wrap gap-2 border-t bg-gray-50">
            <button
              onClick={() => handleDownload(`/transcripts?studentId=${selectedId}${term ? `&term=${encodeURIComponent(term)}` : ""}&format=pdf`, `transcript_${selectedId}.pdf`, "Transcript PDF")}
              className="flex items-center gap-1.5 bg-blue-600 text-white text-sm font-bold px-4 py-2 rounded-xl"
            >
              <Download size={16} /> Transcript PDF
            </button>
            <button
              onClick={() => handleDownload(`/certificate?studentId=${selectedId}&type=degree`, `certificate_${selectedId}.pdf`, "Degree certificate")}
              className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
            >
              <FileText size={16} /> Degree Certificate
            </button>
            <button
              onClick={() => handleDownload(`/certificate?studentId=${selectedId}&type=transfer`, `certificate_${selectedId}.pdf`, "Transfer certificate")}
              className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
            >
              <FileText size={16} /> Transfer Certificate
            </button>
            <select value={examTerm} onChange={(e) => setExamTerm(e.target.value)} className="border rounded-xl px-3 py-2 text-sm bg-white">
              {EXAM_TERMS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button
              onClick={() => handleDownload(`/admit-cards?studentId=${selectedId}&examTerm=${encodeURIComponent(examTerm)}`, `admit_card_${selectedId}.pdf`, "Admit card")}
              className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
            >
              <Download size={16} /> Admit Card
            </button>
            <button
              onClick={() => handleDownload(`/id-cards?studentId=${selectedId}`, `id_card_${selectedId}.pdf`, "ID card")}
              className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
            >
              <CreditCard size={16} /> ID Card (CR80)
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border rounded-2xl shadow-sm p-4 space-y-3">
        <h2 className="font-black text-gray-900">Bulk ID Cards (whole class section)</h2>
        <div className="flex flex-wrap gap-2">
          <input value={bulkClass} onChange={(e) => setBulkClass(e.target.value)} placeholder="Class, e.g. Class 10" className="border rounded-xl px-3 py-2 text-sm" />
          <input value={bulkSection} onChange={(e) => setBulkSection(e.target.value)} placeholder="Section" className="border rounded-xl px-3 py-2 text-sm w-24" />
          <button
            onClick={async () => {
              try {
                const res = await apiClient.post("/id-cards", { classGrade: bulkClass, section: bulkSection }, { responseType: "blob" });
                const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: "application/pdf" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = `id_cards_${bulkClass.replace(/\s+/g, "_")}_${bulkSection}.pdf`;
                link.click();
                URL.revokeObjectURL(url);
                showToast("Bulk ID cards downloaded.", "success");
              } catch {
                showToast("Failed to download bulk ID cards.", "error");
              }
            }}
            className="flex items-center gap-1.5 bg-blue-600 text-white text-sm font-bold px-4 py-2 rounded-xl"
          >
            <Download size={16} /> Download bulk ID cards
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminTranscriptsPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.transcripts.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <TranscriptsContent />
      </Suspense>
    </RequirePermission>
  );
}
