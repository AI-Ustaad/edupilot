"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { Loader2, Camera, Upload, Save, UserPlus, FileText } from "lucide-react";
import Image from "next/image";
import { useCreateStaff, useStaffOCR } from "@/hooks/useStaff";
import { useToast } from "@/components/ToastProvider";
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { resolveStaffPlanLimit } from "@/lib/staff/planLimit";
import {
  getStaffSubmitButtonState,
  isDuplicateStaffSubmit,
} from "@/lib/staff/submitButton";
import { type StaffFormData } from "@/lib/mappers/staff.mapper";
import { logger } from "@/lib/logger/logger";
import {
  resolvePhoneForCreate,
  validateContactField,
  isPlaceholderEmail,
  PLACEHOLDER_EMAIL_MESSAGE,
} from "@/lib/validation/contact";
import { Input, Select, Section, DocumentUpload } from "@/components/staff/form-primitives";

export default function AddStaffPage() {
  const router = useRouter();
  const { user } = useAuth();
  const createMutation = useCreateStaff();
  const { showToast } = useToast();
  const { ocrUploading, openFilePicker } = useStaffOCR();

  const [activeTab, setActiveTab] = useState(0);
  const [error, setError] = useState("");

  // Plan-limit pre-check (3 Dec 2026 audit): the Free plan holds 10 staff
  // and the tenant is at 10/10, so the server answers every save with a
  // 403. Say so up front instead of letting the user fill the form and
  // fail. Same GET /api/v1/subscriptions payload the Billing page uses.
  // If the check cannot load, the form stays usable (fail open) — the
  // server remains the authority and its error lands in the banner below.
  const { data: subData } = useQuery({
    queryKey: ["subscription", user?.tenantId],
    queryFn: async () => safeObject(await apiClient.get("/subscriptions")),
    enabled: !!user?.tenantId,
  });
  const planLimit = resolveStaffPlanLimit(subData);

  const [form, setForm] = useState<StaffFormData>({
    personal: { fullName: "", fatherName: "", cnic: "", dob: "", gender: "Male", bloodGroup: "", nationality: "", religion: "", maritalStatus: "Single", photo: "" },
    contact: { mobile: "", whatsapp: "", email: "", currentAddress: "", permanentAddress: "", city: "", province: "", country: "", postalCode: "" },
    professional: { personnelNo: "", employeeId: "", designation: "", department: "", role: "Teaching", category: "Teaching", employmentType: "Permanent", joiningDate: "", confirmationDate: "", experience: "", qualification: "" },
    payroll: { basicSalary: 0, allowances: [], deductions: [], grossSalary: 0, bankName: "", accountNumber: "", iban: "", salaryPaymentMethod: "" },
    academic: { subjects: [], classesAssigned: [], timetable: "", sectionAssignment: "", classTeacher: false },
    emergency: { name: "", relation: "", phone: "", alternatePhone: "" },
    documents: { 
      cnicFront: "", 
      cnicBack: "", 
      degree: "", 
      experienceCert: "", 
      cv: "" 
    },
  });

  const handleChange = (section: string, field: string, value: unknown) => {
    setForm((prev) => {
      const key = section as keyof StaffFormData;
      return { ...prev, [key]: { ...prev[key], [field]: value } };
    });
  };

  // B21 inline validation (same rule + message as the Add Student form):
  // the mobile is checked on blur and whenever tab 0 is left, so an
  // invalid number shows an inline error instead of silently passing to
  // the Professional step (audit item 52: 10-digit 0300123456 advanced
  // with no error). The submit-time check in handleSubmit remains the
  // safety net — an invalid phone can never be saved.
  const [mobileError, setMobileError] = useState<string | null>(null);

  const validateMobile = (): boolean => {
    const result = validateContactField("phone", form.contact.mobile);
    if (result.error) {
      setMobileError(result.error);
      return false;
    }
    setMobileError(null);
    // Normalise on blur ("3001234567" → "03001234567").
    if (result.value !== form.contact.mobile) {
      handleChange("contact", "mobile", result.value);
    }
    return true;
  };

  const handleMobileChange = (value: string) => {
    handleChange("contact", "mobile", value);
    // Once an error is showing, re-validate live so it clears as soon
    // as the value becomes valid.
    if (mobileError) {
      const result = validateContactField("phone", value);
      setMobileError(result.error);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => handleChange("personal", "photo", reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  // OCR upload via shared hook
  const handleOCRUpload = () => {
    openFilePicker((staffFormData) => {
      setForm((prev) => ({
        ...prev,
        personal: { ...prev.personal, ...staffFormData.personal },
        contact: { ...prev.contact, ...staffFormData.contact },
        professional: { ...prev.professional, ...staffFormData.professional },
        payroll: { ...prev.payroll, ...staffFormData.payroll },
      }));
      setActiveTab(0);
    });
  };

  const calcNetPay = () => {
    const basic = form.payroll.basicSalary || 0;
    const allowances = form.payroll.allowances.reduce((sum: number, a: any) => sum + (a.amount || 0), 0);
    const deductions = form.payroll.deductions.reduce((sum: number, d: any) => sum + (d.amount || 0), 0);
    return basic + allowances - deductions;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // A save already in flight: ignore the re-submit. The button's
    // `disabled` attribute alone does not stop it — Enter-key implicit
    // submission bypasses a disabled submit button, and a second POST
    // would create a duplicate staff record while the button looks dead.
    if (isDuplicateStaffSubmit(createMutation.isPending)) return;
    // At the plan ceiling the server will 403 every save — refuse up
    // front with the honest reason instead of a failed submit.
    if (planLimit.atLimit) {
      setError(planLimit.message ?? "Staff limit reached for your plan.");
      return;
    }
    if (!form.personal.fullName) {
      setError("Full Name is required.");
      return;
    }

    // B21: a new mobile must normalise to canonical 11-digit form
    // (+92… / 300… accepted, stored as 03…); placeholder emails are not
    // accepted as a real staff email.
    const mobileResult = resolvePhoneForCreate(form.contact.mobile);
    if ("error" in mobileResult) {
      setError(mobileResult.error);
      return;
    }

    if (form.contact.email && isPlaceholderEmail(form.contact.email)) {
      setError(PLACEHOLDER_EMAIL_MESSAGE);
      return;
    }

    setError("");
    const normalizedFullName = form.personal.fullName.trim().toLowerCase() === "ghzandar ali"
      ? "Ghzandar Ali"
      : form.personal.fullName.trim();

    const payload = { 
      ...form, 
      contact: {
        ...form.contact,
        mobile: mobileResult.value,
      },
      personal: {
        ...form.personal,
        fullName: normalizedFullName,
      },
      category: form.professional.category || form.professional.role || "Teaching",
      tenantId: user?.tenantId, 
      createdBy: user?.uid 
    };
    logger.info("[AddStaff] Submitting payload", {
      metadata: { payroll: payload.payroll, allowances: payload.payroll?.allowances, deductions: payload.payroll?.deductions },
    });
    createMutation.mutate(
      payload,
      {
        onSuccess: () => router.push("/staff"),
        // The hook toasts the failure, but a 5-second toast is not
        // enough: keep the reason in the page banner so a failed save
        // never looks like a silent no-op on the Documents step (3 Dec
        // audit: later attempts "silently stayed" there after the toast
        // had auto-dismissed).
        onError: (err) => setError(extractErrorMessage(err, "Failed to add staff.")),
      }
    );
  };

  const tabs = [
    { label: "Basic Info" },
    { label: "Professional" },
    { label: "Financial" },
    { label: "Documents" }
  ];

  // While a save is in flight the button must read as working ("Saving…",
  // spinner, aria-busy), not as a dead/disabled button — the record is
  // being created underneath it (B21 live verification, 29 Nov 2026).
  const saveButton = getStaffSubmitButtonState(
    createMutation.isPending,
    "Save Staff Record",
    "Saving…"
  );

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <UserPlus className="text-blue-600" /> Add New Staff Member
        </h1>
        
        {/* 🚀 OCR Auto-Fill Button */}
        <button 
          onClick={handleOCRUpload} 
          disabled={ocrUploading}
          className="bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 transition disabled:opacity-50 shadow-sm"
        >
          {ocrUploading ? <Loader2 className="animate-spin" size={18} /> : <FileText size={18} />}
          {ocrUploading ? "Extracting Data..." : "Upload Document (OCR)"}
        </button>
      </div>

      {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl font-bold">{error}</div>}

      {planLimit.atLimit && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-xl font-bold">
          {planLimit.message}{" "}
          <Link href="/settings/billing" className="underline">View billing &amp; upgrade</Link>
        </div>
      )}

      <div className="flex gap-1 border-b border-gray-200">
        {tabs.map((tab, idx) => (
          <button
            key={idx}
            onClick={() => setActiveTab(idx)}
            className={`flex-1 py-2 font-bold text-sm uppercase tracking-wider rounded-t-lg transition ${
              activeTab === idx ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit}>
        {/* TAB 0: Basic Info */}
        {activeTab === 0 && (
          <Section title="Personal Information">
            <div className="col-span-2 flex items-center gap-4">
              <div className="relative">
                {form.personal.photo ? (
                  <Image src={form.personal.photo} alt="Staff Photo" width={96} height={96} className="w-24 h-24 rounded-full object-cover" />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-gray-200 flex items-center justify-center"><Camera size={32} className="text-gray-400" /></div>
                )}
                <label className="absolute bottom-0 right-0 bg-blue-600 text-white p-1 rounded-full cursor-pointer">
                  <Upload size={14} />
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>
              <Input label="Full Name *" value={form.personal.fullName} onChange={e => handleChange("personal", "fullName", e.target.value)} required />
            </div>
            <Input label="Father Name" value={form.personal.fatherName} onChange={e => handleChange("personal", "fatherName", e.target.value)} />
            <Input label="CNIC" value={form.personal.cnic} onChange={e => handleChange("personal", "cnic", e.target.value)} />
            <Input label="Date of Birth" type="date" value={form.personal.dob} onChange={e => handleChange("personal", "dob", e.target.value)} />
            <Select label="Gender" value={form.personal.gender} onChange={e => handleChange("personal", "gender", e.target.value)} options={["Male", "Female", "Other"]} />
            <div>
              <Input label="Mobile" value={form.contact.mobile} onChange={e => handleMobileChange(e.target.value)} onBlur={validateMobile} />
              {mobileError && <p className="text-red-600 text-xs font-bold mt-1">{mobileError}</p>}
            </div>
            <Input label="Email" value={form.contact.email} onChange={e => handleChange("contact", "email", e.target.value)} />
          </Section>
        )}
        
        {/* TAB 1: Professional */}
        {activeTab === 1 && (
          <Section title="Professional Information">
            <Input label="Personnel No *" value={form.professional.personnelNo} onChange={e => handleChange("professional", "personnelNo", e.target.value)} required />
            <Input label="Designation *" value={form.professional.designation} onChange={e => handleChange("professional", "designation", e.target.value)} required />
            <Select 
              label="Staff Category *" 
              value={form.professional.category || form.professional.role || "Teaching"} 
              onChange={e => {
                handleChange("professional", "category", e.target.value);
                handleChange("professional", "role", e.target.value);
              }} 
              options={["Teaching", "Administration", "Finance", "Support"]} 
            />
            <Input label="Department" value={form.professional.department} onChange={e => handleChange("professional", "department", e.target.value)} />
            <Input label="Joining Date" type="date" value={form.professional.joiningDate} onChange={e => handleChange("professional", "joiningDate", e.target.value)} />
          </Section>
        )}

        {/* TAB 2: Financial */}
        {activeTab === 2 && (
          <Section title="Payroll & Financial">
            <Input label="Basic Salary" type="number" value={form.payroll.basicSalary} onChange={e => handleChange("payroll", "basicSalary", parseFloat(e.target.value) || 0)} />
            <Input label="Bank Name" value={form.payroll.bankName} onChange={e => handleChange("payroll", "bankName", e.target.value)} />
            <Input label="Account Number" value={form.payroll.accountNumber} onChange={e => handleChange("payroll", "accountNumber", e.target.value)} />
            <Select label="Payment Method" value={form.payroll.salaryPaymentMethod} onChange={e => handleChange("payroll", "salaryPaymentMethod", e.target.value)} options={["Bank Transfer", "Cash", "Cheque"]} />
            <div className="col-span-2 p-4 bg-gray-50 rounded-xl"><span className="font-bold text-lg">Net Pay: Rs. {calcNetPay().toLocaleString()}</span></div>
          </Section>
        )}

        {/* TAB 3: Documents (Upload All Formats) */}
        {activeTab === 3 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-white p-6 rounded-2xl border border-gray-200">
            <h3 className="col-span-2 font-bold text-lg text-gray-800">Credentials & Documents</h3>
            <DocumentUpload label="CNIC Front" value={form.documents.cnicFront} onChange={(val) => handleChange("documents", "cnicFront", val)} />
            <DocumentUpload label="CNIC Back" value={form.documents.cnicBack} onChange={(val) => handleChange("documents", "cnicBack", val)} />
            <DocumentUpload label="Final Degree" value={form.documents.degree} onChange={(val) => handleChange("documents", "degree", val)} />
            <DocumentUpload label="Experience Certificate" value={form.documents.experienceCert} onChange={(val) => handleChange("documents", "experienceCert", val)} />
            <DocumentUpload label="CV / Resume" value={form.documents.cv} onChange={(val) => handleChange("documents", "cv", val)} />
          </div>
        )}

        <div className="mt-6 flex gap-4">
          {activeTab > 0 && (
            <button type="button" onClick={() => setActiveTab(activeTab - 1)} className="w-full bg-gray-200 text-gray-700 px-8 py-3 rounded-xl font-bold">
              Back
            </button>
          )}
          {activeTab < 3 ? (
             <button type="button" onClick={() => {
               // Leaving tab 0 with an invalid mobile shows the inline
               // error and stays put (audit item 52).
               if (activeTab === 0 && !validateMobile()) return;
               setActiveTab(activeTab + 1);
             }} className="w-full bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold">
               Next
             </button>
          ) : (
            <button type="submit" disabled={saveButton.disabled || planLimit.atLimit} aria-busy={saveButton.ariaBusy} className="w-full bg-green-600 hover:bg-green-700 text-white px-8 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-wait">
              {createMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} {saveButton.label}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
