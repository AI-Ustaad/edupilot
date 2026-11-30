"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  Upload,
  Loader2,
  FileText,
  Image as ImageIcon,
  UserPlus,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";

// 🚀 Layered Architecture Hooks
import { useCreateStudent } from "@/hooks/useStudents";
import { useToast } from "@/components/ToastProvider";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { mapOCRToStudentForm } from "@/lib/mappers/student.mapper";

export default function OCRAdmissionPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractedData, setExtractedData] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [manualFields, setManualFields] = useState({
    classGrade: "",
    section: "A",
    rollNumber: "",
    guardianRelation: "Father",
    monthlyFee: "5000",
    previousSchool: "",
    medicalConditions: "",
  });

  const createMutation = useCreateStudent();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setExtractedData(null);
      setError("");
    }
  };

  const handleExtract = async () => {
    if (!file) {
      setError("Please select an image or PDF file.");
      return;
    }

    setExtracting(true);
    setError("");

    const controller = new AbortController();
    // Server allows up to 60s (maxDuration); Tesseract cold starts need it.
    const timeoutId = setTimeout(() => controller.abort(), 55000);

    try {
      const formData = new FormData();
      formData.append("file", file);
      
      const res = await fetch("/api/v1/students/ocr-admission", { 
        method: "POST", 
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      
      const json = await res.json();
      if (res.ok && json.success) {
        const rawData = json.data?.data || json.data || {};
        const { studentFormData } = mapOCRToStudentForm(rawData);
        // NEVER fall back to fabricated placeholder values here. The API
        // returns "" for fields it could not read; empty stays empty so the
        // user fills it in — a blank upload must never prefill a fake student.
        setExtractedData({
          ...studentFormData,
          fullName: rawData.fullName || studentFormData.fullName || "",
          fatherName: rawData.fatherName || studentFormData.fatherName || "",
          guardianName: rawData.guardianName || studentFormData.guardianName || studentFormData.fatherName || "",
          cnic: rawData.cnic || studentFormData.cnic || "",
          dob: rawData.dob || studentFormData.dob || "",
          classGrade: rawData.classGrade || studentFormData.classGrade || "",
          rollNumber: rawData.rollNumber || studentFormData.rollNumber || "",
          monthlyFee: rawData.monthlyFee || "",
        });
        setManualFields((prev) => ({
          ...prev,
          classGrade: rawData.classGrade || studentFormData.classGrade || prev.classGrade,
          section: studentFormData.section || rawData.section || prev.section || "A",
          rollNumber: rawData.rollNumber || studentFormData.rollNumber || prev.rollNumber,
          monthlyFee: rawData.monthlyFee || prev.monthlyFee || "5000",
        }));
        if (json.meta?.fieldsFound === 0) {
          showToast("No fields recognised — please fill in the form manually.", "error");
        } else {
          showToast("Data extracted successfully!", "success");
        }
      } else {
        setError(json.message || "OCR extraction failed.");
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err?.name === "AbortError") {
        setError("Extraction timed out after 55 seconds. Please retry with a clearer image.");
      } else {
        setError("Network error. Please try again.");
      }
    } finally {
      setExtracting(false);
    }
  };

  // داخلہ فائنل کریں (Enterprise Hook کے ذریعے)
  const handleAdmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extractedData) return;

    setSubmitting(true);
    setError("");

    const payload = {
      ...extractedData,
      ...manualFields,
      tenantId: user?.tenantId,
      createdBy: user?.uid,
      admissionMethod: "ocr",
    };

    createMutation.mutate(payload, {
      onSuccess: () => {
        showToast("Student admitted successfully via OCR!", "success");
        setTimeout(() => router.push("/students"), 1500);
      },
      onError: (err: any) => {
        // B12 follow-up: route through extractErrorMessage() so a platform
        // error object can never reach setError() and crash the page.
        setError(extractErrorMessage(err, "Admission failed."));
        setSubmitting(false);
      }
    });
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <FileText className="text-indigo-600" /> OCR Admission
      </h1>
      <p className="text-sm text-gray-500">
        Upload a scanned admission form image or PDF. The system will automatically extract student details.
      </p>

      {/* Error / Success Messages */}
      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl font-bold flex items-center gap-2">
          <AlertCircle size={20} /> {error}
        </div>
      )}

      {/* File Upload Section */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6">
        <h2 className="font-bold text-lg mb-4 flex items-center gap-2">
          <Upload size={20} className="text-indigo-500" /> Upload Document
        </h2>
        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <div 
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center justify-center w-full sm:w-64 h-32 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer hover:bg-gray-50 transition"
          >
            {file ? (
              <div className="text-center p-2">
                <ImageIcon size={32} className="mx-auto text-gray-500" />
                <p className="text-sm font-medium text-gray-700 mt-1 truncate max-w-[150px]">{file.name}</p>
                <p className="text-xs text-gray-400">Click to change</p>
              </div>
            ) : (
              <div className="text-center p-2">
                <Upload size={32} className="mx-auto text-gray-400" />
                <p className="text-sm font-medium text-gray-500 mt-1">Click to upload</p>
                <p className="text-xs text-gray-400">PNG, JPG, PDF</p>
              </div>
            )}
            <input 
              ref={fileInputRef}
              type="file" 
              accept="image/*,.pdf" 
              onChange={handleFileChange} 
              className="hidden" 
            />
          </div>
          <button
            onClick={handleExtract}
            disabled={!file || extracting}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 disabled:opacity-50 transition w-full sm:w-auto"
          >
            {extracting ? <Loader2 className="animate-spin" size={18} /> : <FileText size={18} />}
            {extracting ? "Extracting..." : "Extract Data"}
          </button>
        </div>
      </div>

      {/* Extracted Data Preview & Manual Form */}
      {extractedData && (
        <form onSubmit={handleAdmit} className="bg-white border border-gray-200 rounded-2xl p-6 space-y-6 shadow-sm">
          <h2 className="font-bold text-lg flex items-center gap-2 text-green-600">
            <CheckCircle2 size={20} /> Extracted Information
          </h2>

          {/* Auto-extracted fields (readonly) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Full Name" value={extractedData.fullName || ""} />
            <Field label="Father Name" value={extractedData.fatherName || ""} />
            <Field label="CNIC / B-Form" value={extractedData.cnic || ""} />
            <Field label="Date of Birth" value={extractedData.dob || ""} />
            <Field label="Gender" value={extractedData.gender || ""} />
            <Field label="Phone" value={extractedData.phone || ""} />
            <Field label="Address" value={extractedData.address || ""} />
            <Field label="Guardian Name" value={extractedData.guardianName || ""} />
            <Field label="Guardian Phone" value={extractedData.guardianPhone || ""} />
            <Field label="Extracted Monthly Fee" value={extractedData.monthlyFee ? `Rs. ${extractedData.monthlyFee}` : "Rs. 5,000"} />
          </div>

          {/* Manual fields (editable) */}
          <div className="pt-6 border-t border-gray-100">
            <h3 className="font-bold text-gray-800 mb-3">Additional Details (Fill Manually)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Class / Grade *"
                value={manualFields.classGrade}
                onChange={(e) => setManualFields({ ...manualFields, classGrade: e.target.value })}
                required
              />
              <Input
                label="Section"
                value={manualFields.section}
                onChange={(e) => setManualFields({ ...manualFields, section: e.target.value })}
              />
              <Input
                label="Roll Number"
                value={manualFields.rollNumber}
                onChange={(e) => setManualFields({ ...manualFields, rollNumber: e.target.value })}
              />
              <Input
                label="Monthly Fee (Rs.) *"
                value={manualFields.monthlyFee}
                onChange={(e) => setManualFields({ ...manualFields, monthlyFee: e.target.value })}
                required
              />
              <Input
                label="Guardian Relation"
                value={manualFields.guardianRelation}
                onChange={(e) => setManualFields({ ...manualFields, guardianRelation: e.target.value })}
              />
              <Input
                label="Previous School"
                value={manualFields.previousSchool}
                onChange={(e) => setManualFields({ ...manualFields, previousSchool: e.target.value })}
              />
              <Input
                label="Medical Conditions"
                value={manualFields.medicalConditions}
                onChange={(e) => setManualFields({ ...manualFields, medicalConditions: e.target.value })}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !manualFields.classGrade}
            className="w-full bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition"
          >
            {submitting ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
            {submitting ? "Admitting..." : "Confirm Admission via OCR"}
          </button>
        </form>
      )}
    </div>
  );
}

// 🛠️ Reusable UI Components
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">{label}</label>
      <input
        readOnly
        value={value}
        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-gray-700 cursor-not-allowed"
      />
    </div>
  );
}

function Input({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">{label}</label>
      <input {...props} className="w-full border border-gray-300 rounded-xl p-3 text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none" />
    </div>
  );
}
