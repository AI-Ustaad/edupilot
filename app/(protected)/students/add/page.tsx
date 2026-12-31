"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { Loader2, UserPlus, Upload, Camera } from "lucide-react";
import Image from "next/image";
import apiClient from "@/lib/api/client";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import toast from "react-hot-toast";
import { useClasses } from "@/hooks/useClasses";
import { useSections } from "@/hooks/useSections";
import { useCreateStudent } from "@/hooks/useStudents";
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";
import { validateContactField, validateGuardianEmail } from "@/lib/validation/contact";

export default function AddStudentPage() {
  const router = useRouter();
  const { user } = useAuth();

  // N30: create through the hook, not a bare apiClient.post — the hook
  // invalidates the students/classes/fees/attendance/results/dashboard
  // queries on success, so the /students list shows the new student
  // immediately after navigation instead of serving 60s-stale cache
  // (the live client's staleTime) until a manual reload.
  const createStudent = useCreateStudent();

  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  // B21 live fix: inline per-field errors for the contact fields. The
  // validator used to run only at submit, and the browser's native
  // `required` check on Full Name / Class blocks onSubmit before the
  // phone check can ever run — so an invalid phone showed no message,
  // no invalid marker and no normalisation while typing.
  const [fieldErrors, setFieldErrors] = useState<{
    phone?: string | null;
    guardianPhone?: string | null;
    email?: string | null;
  }>({});

  // 🔄 Load classes from tenant classes API via useClasses()
  const { data: classesData = [], isLoading: classesLoading } = useClasses();

  // Canonical class list derived from tenant classes or canonical fallback
  const availableClasses = useMemo(() => {
    const list = Array.from(
      new Set(
        classesData
          .map((c: any) => formatClassLabel(c.classGrade || c.name || c.className))
          .filter(Boolean)
      )
    ).sort((a: string, b: string) => {
      const numA = parseInt(a.replace(/\D/g, ""), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ""), 10) || 0;
      return numA - numB;
    });

    if (list.length > 0) return list;
    return Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`);
  }, [classesData]);

  const [form, setForm] = useState({
    fullName: "",
    fatherName: "",
    cnic: "",
    dob: "",
    gender: "Male",
    bloodGroup: "",
    religion: "",
    nationality: "",
    phone: "",
    email: "",
    address: "",
    classGrade: "",
    section: "A",
    rollNumber: "",
    admissionNumber: "",
    monthlyFee: 5000,
    guardianName: "",
    guardianRelation: "",
    guardianPhone: "",
    previousSchool: "",
    medicalConditions: "",
    photoBase64: "",
  });

  // B23: pre-fill the smallest unused roll number (gap-filling) so the
  // form never submits a blank roll; the user can still change it, and
  // the server assigns one anyway if it is left blank.
  useEffect(() => {
    let cancelled = false;
    apiClient.get("/students/next-roll-number")
      .then((res: any) => {
        const next = res?.data?.data?.rollNumber ?? res?.data?.rollNumber;
        if (!cancelled && next !== undefined && next !== null && String(next).trim() !== "") {
          setForm((prev) => (prev.rollNumber ? prev : { ...prev, rollNumber: String(next) }));
        }
      })
      .catch(() => { /* leave blank — the server assigns one on save */ });
    return () => { cancelled = true; };
  }, []);

  // T8: sections come from the tenant's sections collection (for the
  // selected class) or the published config — never the literal
  // ["A","B","C"]. sectionsAreDefault is true only when the tenant has no
  // section data at all, in which case the UI shows the neutral default.
  const { sections: availableSections, isDefault: sectionsAreDefault } = useSections(form.classGrade || undefined);

  const handleChange = (field: string, value: any) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // B21 live fix: validate a contact field on blur — an invalid phone
  // (e.g. 10-digit "0300123456") shows its message + invalid marker
  // immediately, and a valid non-canonical phone ("3001234567",
  // "+92 300 1234567") is normalised in place to 03001234567.
  // Guardian email is REQUIRED (feature #2 follow-up, 8 Dec 2026): an
  // empty or invalid email shows its message on blur, like the phones.
  const handleContactBlur = (field: "phone" | "guardianPhone" | "email") => {
    const next = field === "email"
      ? validateGuardianEmail(form[field])
      : validateContactField("phone", form[field]);
    if (next.value !== form[field]) {
      setForm((prev) => ({ ...prev, [field]: next.value }));
    }
    setFieldErrors((prev) => ({ ...prev, [field]: next.error }));
  };

  // Re-validate live only once the field already shows an error, so the
  // message clears the moment the input becomes valid — without nagging
  // while the user is still typing a fresh value. The value is NOT
  // rewritten here (normalisation happens on blur, never mid-typing).
  const handleContactChange = (field: "phone" | "guardianPhone" | "email", value: string) => {
    handleChange(field, value);
    if (fieldErrors[field]) {
      const next = field === "email"
        ? validateGuardianEmail(value)
        : validateContactField("phone", value);
      setFieldErrors((prev) => ({ ...prev, [field]: next.error }));
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => handleChange("photoBase64", reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName || !form.classGrade) {
      setError("Name and Class are required.");
      return;
    }

    // B21: new phones must normalise to canonical 11-digit form
    // (+92… / 300… accepted, stored as 03…); legacy 10-digit values are
    // rejected for NEW records, and placeholder emails are not accepted.
    // Guardian email is REQUIRED (feature #2 follow-up): the same
    // validateGuardianEmail() as the blur handlers, so submit and inline
    // feedback can never disagree — and the failing field gets its
    // inline marker too, not just the top banner.
    const phoneNext = validateContactField("phone", form.phone);
    const guardianNext = validateContactField("phone", form.guardianPhone);
    const emailNext = validateGuardianEmail(form.email);
    if (phoneNext.error || guardianNext.error || emailNext.error) {
      setFieldErrors({
        phone: phoneNext.error,
        guardianPhone: guardianNext.error,
        email: emailNext.error,
      });
      setError(phoneNext.error || guardianNext.error || emailNext.error || "");
      return;
    }
    setFieldErrors({ phone: null, guardianPhone: null, email: null });

    const studentPhone = phoneNext.value;
    const guardianPhone = guardianNext.value;

    setError("");
    setIsCreating(true);

    try {
      const nameParts = form.fullName.trim().split(" ");
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(" ") || undefined;
      const normalizedClass = formatClassLabel(form.classGrade);
      // T8: preserving normalizer — a "Blue" section must be stored as
      // "Blue", not reduced to a single letter by cleanSectionName.
      const normalizedSection = normalizeSectionName(form.section) || "A";
      const feeNum = Number(form.monthlyFee) || 0; // explicit 0 = no fee; never invent Rs 5,000 (13 Dec write-test)

      // 🚀 ENTERPRISE DOMAIN AGGREGATE PAYLOAD
      const payload = {
        identity: {
          admissionNumber: form.admissionNumber || `ADM-${Date.now().toString().slice(-6)}`,
          rollNumber: form.rollNumber ? String(form.rollNumber) : undefined,
          cnicOrBForm: form.cnic || undefined,
        },
        personal: {
          firstName,
          lastName,
          dateOfBirth: form.dob || undefined,
          gender: form.gender || "Male",
          avatarUrl: form.photoBase64 || undefined,
        },
        academic: {
          campusId: user?.tenantId || "default-campus",
          classId: normalizedClass,
          sectionId: normalizedSection,
          admissionDate: new Date().toISOString().split("T")[0],
        },
        parentReferences: {
          primaryParentId: null,
          emergencyContactPhone: guardianPhone || studentPhone || undefined,
        },
        contacts: {
          phone: studentPhone || undefined,
          email: emailNext.value || undefined,
          address: form.address || undefined,
        },
        guardian: {
          name: form.guardianName || form.fatherName || undefined,
          relation: form.guardianRelation || undefined,
          phone: guardianPhone || undefined,
        },
        medical: {
          bloodGroup: form.bloodGroup || undefined,
          conditions: form.medicalConditions || undefined,
        },
        demographics: {
          religion: form.religion || undefined,
          nationality: form.nationality || undefined,
          previousSchool: form.previousSchool || undefined,
        },
        status: "Active",
        admissionStatus: "approved",
        monthlyFee: feeNum,
        // Legacy flat fields for broad compatibility
        fullName: form.fullName.trim(),
        classGrade: normalizedClass,
        section: normalizedSection,
        dob: form.dob || undefined,
        // Guardian email (feature #2 follow-up): flat field so the
        // server stores it directly as the parent-alert recipient.
        guardianEmail: emailNext.value || undefined,
        metadata: {
          version: 1,
          source: "web",
        },
      };

      await createStudent.mutateAsync(payload);

      toast.success("Student successfully onboarded!");
      router.push("/students");
    } catch (err: any) {
      // B12 follow-up: route through extractErrorMessage() so a platform
      // error object can never reach setError() and crash the page. Keep
      // the first validation error when it is a plain string.
      const firstValidationError = err?.response?.data?.errors?.[0]?.message;
      const errorMsg =
        typeof firstValidationError === "string" && firstValidationError.trim()
          ? firstValidationError
          : extractErrorMessage(err, "Failed to admit student to the Enterprise Domain.");
      setError(errorMsg);
    } finally {
      setIsCreating(false);
    }
  };

  if (classesLoading) {
    return (
      <div className="p-8 flex justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <UserPlus className="text-blue-600" /> Admit New Student
      </h1>

      {error && (
        <div className="bg-red-50 text-red-700 p-3 rounded-xl font-bold border border-red-200">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-gray-200 rounded-2xl p-6 space-y-6 shadow-sm"
      >
        {/* Photo Upload */}
        <div className="flex items-center gap-4">
          <div className="relative">
            {form.photoBase64 ? (
              <Image
                src={form.photoBase64}
                alt="Student Photo"
                width={96}
                height={96}
                className="w-24 h-24 rounded-full object-cover border-4 border-blue-50"
              />
            ) : (
              <div className="w-24 h-24 rounded-full bg-gray-50 flex items-center justify-center border-4 border-gray-100">
                <Camera size={32} className="text-gray-300" />
              </div>
            )}
            <label className="absolute bottom-0 right-0 bg-blue-600 hover:bg-blue-700 text-white p-2 rounded-full cursor-pointer shadow-lg transition">
              <Upload size={14} />
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
          </div>
          <div>
            <h3 className="font-bold text-gray-800">Student Identity Photo</h3>
            <p className="text-sm text-gray-500">Upload a clear, front-facing photograph</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Input label="Full Name *" value={form.fullName} onChange={e => handleChange("fullName", e.target.value)} required placeholder="Ali Khan" />
          <Input label="Father Name" value={form.fatherName} onChange={e => handleChange("fatherName", e.target.value)} placeholder="Tariq Khan" />
          <Input label="CNIC / B-Form" value={form.cnic} onChange={e => handleChange("cnic", e.target.value)} placeholder="xxxxx-xxxxxxx-x" />
          <Input label="Date of Birth" type="date" value={form.dob} onChange={e => handleChange("dob", e.target.value)} />
          <Select label="Gender" value={form.gender} onChange={e => handleChange("gender", e.target.value)} options={["Male", "Female", "Other"]} />
          <Input label="Blood Group" value={form.bloodGroup} onChange={e => handleChange("bloodGroup", e.target.value)} placeholder="O+" />
          <Input label="Religion" value={form.religion} onChange={e => handleChange("religion", e.target.value)} placeholder="Islam" />
          <Input label="Nationality" value={form.nationality} onChange={e => handleChange("nationality", e.target.value)} placeholder="Pakistani" />
          <Input label="Phone" value={form.phone} onChange={e => handleContactChange("phone", e.target.value)} onBlur={() => handleContactBlur("phone")} error={fieldErrors.phone} placeholder="0300-0000000" />
          <Input label="Guardian Email *" value={form.email} onChange={e => handleContactChange("email", e.target.value)} onBlur={() => handleContactBlur("email")} error={fieldErrors.email} placeholder="parent@example.com" required />
          <Input label="Address" value={form.address} onChange={e => handleChange("address", e.target.value)} placeholder="123 Main Street" />

          {/* 🚀 DYNAMIC CLASSES DROPDOWN */}
          <div>
            <label className="text-sm font-bold text-gray-700 mb-1.5 block">Class / Grade *</label>
            <select
              value={form.classGrade}
              onChange={e => handleChange("classGrade", e.target.value)}
              required
              className="w-full border border-gray-200 bg-gray-50 rounded-xl p-2.5 text-gray-900 focus:ring-2 focus:ring-blue-500 focus:bg-white outline-none transition"
            >
              <option value="">-- Select Class --</option>
              {availableClasses.map((clsName) => (
                <option key={clsName} value={clsName}>{clsName}</option>
              ))}
            </select>
          </div>

          {/* 🚀 DYNAMIC SECTIONS DROPDOWN */}
          <div>
            <label className="text-sm font-bold text-gray-700 mb-1.5 block">Section</label>
            <select
              value={form.section}
              onChange={e => handleChange("section", e.target.value)}
              className="w-full border border-gray-200 bg-gray-50 rounded-xl p-2.5 text-gray-900 focus:ring-2 focus:ring-blue-500 focus:bg-white outline-none transition"
            >
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>Section {sec}</option>
              ))}
            </select>
            {sectionsAreDefault && <p className="text-[11px] text-gray-500 mt-1">Default section — configure sections in School Setup.</p>}
          </div>

          <Input label="Monthly Fee (Rs)" type="number" value={form.monthlyFee} onChange={e => handleChange("monthlyFee", Number(e.target.value) || 0)} placeholder="5000" />
          <Input label="Roll Number" value={form.rollNumber} onChange={e => handleChange("rollNumber", e.target.value)} placeholder="101" />
          <Input label="Admission Number" value={form.admissionNumber} onChange={e => handleChange("admissionNumber", e.target.value)} placeholder="Leave blank to auto-generate" />
          <Input label="Guardian Name" value={form.guardianName} onChange={e => handleChange("guardianName", e.target.value)} />
          <Input label="Guardian Relation" value={form.guardianRelation} onChange={e => handleChange("guardianRelation", e.target.value)} placeholder="Uncle, Brother, etc." />
          <Input label="Guardian Phone" value={form.guardianPhone} onChange={e => handleContactChange("guardianPhone", e.target.value)} onBlur={() => handleContactBlur("guardianPhone")} error={fieldErrors.guardianPhone} />
          <Input label="Previous School" value={form.previousSchool} onChange={e => handleChange("previousSchool", e.target.value)} />
          <Input label="Medical Conditions" value={form.medicalConditions} onChange={e => handleChange("medicalConditions", e.target.value)} placeholder="Allergies, etc." />
        </div>

        <div className="pt-4 border-t border-gray-100 flex justify-end">
          <button
            type="submit"
            disabled={isCreating}
            className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold flex items-center gap-2 transition disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {isCreating ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
            {isCreating ? "Synchronizing to Domain..." : "Confirm Admission"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Input({ label, error, ...props }: { label: string; error?: string | null } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="text-sm font-bold text-gray-700 mb-1.5 block">{label}</label>
      <input
        {...props}
        aria-invalid={error ? true : undefined}
        className={`w-full border rounded-xl p-2.5 text-gray-900 focus:ring-2 focus:ring-blue-500 focus:bg-white outline-none transition ${error ? "border-red-400 bg-red-50" : "border-gray-200 bg-gray-50"}`}
      />
      {error && <p className="mt-1 text-sm font-semibold text-red-600">{error}</p>}
    </div>
  );
}

function Select({ label, options, ...props }: { label: string; options: string[] } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div>
      <label className="text-sm font-bold text-gray-700 mb-1.5 block">{label}</label>
      <select {...props} className="w-full border border-gray-200 bg-gray-50 rounded-xl p-2.5 text-gray-900 focus:ring-2 focus:ring-blue-500 focus:bg-white outline-none transition">
        {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
      </select>
    </div>
  );
}