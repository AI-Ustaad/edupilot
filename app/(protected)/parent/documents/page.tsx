"use client";
import { Suspense, useState } from "react";
import { Loader2, AlertCircle, Users, Award, FileText, Download, CreditCard, GraduationCap } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentTranscripts } from "@/hooks/useParents";
import apiClient from "@/lib/api/client";
import { useToast } from "@/components/ToastProvider";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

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

function DocumentsContent() {
  const { showToast } = useToast();
  const [examTerm, setExamTerm] = useState("Final Exams");
  const { data: transcripts = [], isLoading, error } = useParentTranscripts();

  const handleDownload = async (url: string, filename: string, label: string) => {
    try {
      await downloadPdf(url, filename);
      showToast(`${label} downloaded.`, "success");
    } catch {
      showToast(`Failed to download ${label}.`, "error");
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load documents.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <GraduationCap className="text-blue-600" /> Documents
      </h1>
      <p className="text-sm text-gray-500">
        Transcripts with GPA, certificates, admit cards and ID cards for your children.
        GPA scale (international 4.0 standard): A+ 4.0, A 4.0, B 3.0, C 2.0, D 1.0, F 0.0.
      </p>

      <div className="flex items-center gap-2 text-sm">
        <label className="font-bold text-gray-700">Admit card exam:</label>
        <select value={examTerm} onChange={(e) => setExamTerm(e.target.value)} className="border rounded-xl px-3 py-2 bg-white">
          {EXAM_TERMS.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      {transcripts.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <Users size={48} className="text-gray-300" />
          <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
        </div>
      ) : (
        (transcripts as any[]).map((t) => {
          const studentId = t.student?.studentId || "";
          return (
            <div key={studentId} className="bg-white border rounded-2xl shadow-sm overflow-hidden">
              <div className="p-4 border-b flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                  <Award className="text-blue-600" size={20} />
                </div>
                <div>
                  <h2 className="font-black text-gray-900">{t.student?.fullName || "N/A"}</h2>
                  <p className="text-xs text-gray-500 font-bold uppercase">
                    {formatClassSectionLabel(t.student?.classGrade, t.student?.section) || "N/A"} · Roll {t.student?.rollNumber ?? "N/A"} · Overall {t.overallPercentage}% ({t.overallGrade}) · GPA {t.cumulativeGpa !== null ? t.cumulativeGpa.toFixed(2) : "—"} · {t.passed ? "PASS" : "FAIL"}
                  </p>
                </div>
              </div>
              {t.terms.length === 0 ? (
                <p className="p-6 text-gray-400 font-medium text-center">No marks recorded yet.</p>
              ) : (
                t.terms.map((block: any) => (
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
                  onClick={() => handleDownload(`/parents/transcripts?studentId=${studentId}&format=pdf`, `transcript_${studentId}.pdf`, "Transcript PDF")}
                  className="flex items-center gap-1.5 bg-blue-600 text-white text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <Download size={16} /> Transcript PDF
                </button>
                <button
                  onClick={() => handleDownload(`/parents/certificates?studentId=${studentId}&type=degree`, `certificate_${studentId}.pdf`, "Degree certificate")}
                  className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <FileText size={16} /> Degree Certificate
                </button>
                <button
                  onClick={() => handleDownload(`/parents/certificates?studentId=${studentId}&type=transfer`, `certificate_${studentId}.pdf`, "Transfer certificate")}
                  className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <FileText size={16} /> Transfer Certificate
                </button>
                <button
                  onClick={() => handleDownload(`/parents/admit-card?studentId=${studentId}&examTerm=${encodeURIComponent(examTerm)}`, `admit_card_${studentId}.pdf`, "Admit card")}
                  className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <Download size={16} /> Admit Card ({examTerm})
                </button>
                <button
                  onClick={() => handleDownload(`/parents/id-card?studentId=${studentId}`, `id_card_${studentId}.pdf`, "ID card")}
                  className="flex items-center gap-1.5 bg-white border text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <CreditCard size={16} /> ID Card
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export default function ParentDocumentsPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <DocumentsContent />
      </Suspense>
    </RequirePermission>
  );
}
