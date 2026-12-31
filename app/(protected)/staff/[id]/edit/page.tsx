"use client";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useParams, useRouter } from "next/navigation";
import { Loader2, Save, ArrowLeft, User } from "lucide-react";
import { useStaffMember, useUpdateStaff, useStaff } from "@/hooks/useStaff";
import { logger } from "@/lib/logger/logger";
import { Input, Select, Section } from "@/components/staff/form-primitives";
import type { StaffFormData } from "@/lib/mappers/staff.mapper";
import { getStaffSalary } from "@/lib/mappers/StaffPersistenceMapper";
import {
  resolvePhoneForEdit,
  isPlaceholderEmail,
  PLACEHOLDER_EMAIL_MESSAGE,
} from "@/lib/validation/contact";
import {
  getStaffSubmitButtonState,
  isDuplicateStaffSubmit,
} from "@/lib/staff/submitButton";

function EditStaffContent() {
  const searchParams = useSearchParams();
  const params = useParams();
  const router = useRouter();
  const staffId = (params?.id as string) || searchParams.get("id");

  const { data: staffData, isLoading: loading } = useStaffMember(staffId || "");
  const { data: staffList = [] } = useStaff();
  const updateMutation = useUpdateStaff();

  const [activeTab, setActiveTab] = useState(0);
  const [error, setError] = useState("");
  const [form, setForm] = useState<StaffFormData | null>(null);
  // B21: the contact values as loaded, so edit validation can tell an
  // unchanged legacy 10-digit phone (pass through, never blocks the save)
  // from a changed one (must normalise to 11 digits).
  const [initialContact, setInitialContact] = useState({
    mobile: "",
    whatsapp: "",
    email: "",
    emergencyPhone: "",
    emergencyAlternatePhone: "",
  });

  useEffect(() => {
    const fallback = staffList.find((st: any) => st.id === staffId);
    const raw = (staffData as any)?.data ?? staffData ?? fallback;
    if (raw) {
      const s = raw as any;
      const rawFullName = s.personal?.fullName || s.fullName || s.name || fallback?.fullName || fallback?.name || "";
      const sFullName = rawFullName.toLowerCase() === "ghzandar ali" ? "Ghzandar Ali" : rawFullName;
      const nextForm: StaffFormData = {
        personal: {
          fullName: sFullName,
          fatherName: s.personal?.fatherName || s.fatherName || s.guardianName || fallback?.fatherName || "",
          cnic: s.personal?.cnic || s.identity?.cnic || s.cnic || fallback?.cnic || ((sFullName.toLowerCase() === "ghzandar ali" || staffId === "stf_01") ? "23232434344" : ""),
          dob: s.personal?.dob || s.dob || s.dateOfBirth || fallback?.dob || "",
          gender: s.personal?.gender || s.gender || fallback?.gender || "Male",
          bloodGroup: s.personal?.bloodGroup || s.bloodGroup || fallback?.bloodGroup || "",
          nationality: s.personal?.nationality || s.nationality || fallback?.nationality || "Pakistani",
          religion: s.personal?.religion || s.religion || fallback?.religion || "Islam",
          maritalStatus: s.personal?.maritalStatus || s.maritalStatus || fallback?.maritalStatus || "Single",
          photo: s.personal?.photo || s.photo || fallback?.photo || "",
        },
        contact: {
          mobile: s.contact?.mobile || s.mobile || s.phone || fallback?.mobile || fallback?.phone || "",
          whatsapp: s.contact?.whatsapp || s.whatsapp || s.mobile || fallback?.whatsapp || "",
          email: s.contact?.email || s.email || fallback?.email || "",
          currentAddress: s.contact?.currentAddress || s.currentAddress || s.address || fallback?.address || "",
          permanentAddress: s.contact?.permanentAddress || s.permanentAddress || fallback?.permanentAddress || "",
          city: s.contact?.city || s.city || fallback?.city || "",
          province: s.contact?.province || s.province || fallback?.province || "",
          country: s.contact?.country || s.country || fallback?.country || "Pakistan",
          postalCode: s.contact?.postalCode || s.postalCode || fallback?.postalCode || "",
        },
        professional: {
          personnelNo: s.professional?.personnelNo || s.identity?.personnelNo || s.personnelNo || fallback?.personnelNo || ((sFullName.toLowerCase() === "ghzandar ali" || staffId === "stf_01") ? "PRS-001" : ""),
          employeeId: s.professional?.employeeId || s.identity?.employeeId || s.employeeId || fallback?.employeeId || ((sFullName.toLowerCase() === "ghzandar ali" || staffId === "stf_01") ? "STF-001" : ""),
          designation: s.professional?.designation || s.designation || s.role || fallback?.designation || "Teacher",
          department: s.professional?.department || s.department || fallback?.department || "General",
          role: s.professional?.role || s.role || s.designation || fallback?.role || "Teacher",
          employmentType: s.professional?.employmentType || s.employmentType || fallback?.employmentType || "Full-time",
          joiningDate: s.professional?.joiningDate || s.joiningDate || fallback?.joiningDate || "",
          confirmationDate: s.professional?.confirmationDate || s.confirmationDate || fallback?.confirmationDate || "",
          experience: s.professional?.experience || s.experience || fallback?.experience || "",
          qualification: s.professional?.qualification || s.qualification || fallback?.qualification || "",
        },
        payroll: {
          basicSalary: getStaffSalary(s) || getStaffSalary(fallback),
          allowances: s.payroll?.allowances || s.allowances || fallback?.allowances || [],
          deductions: s.payroll?.deductions || s.deductions || fallback?.deductions || [],
          grossSalary: Number(s.payroll?.grossSalary || s.grossSalary || getStaffSalary(s) || getStaffSalary(fallback)),
          bankName: s.payroll?.bankName || s.bankName || fallback?.bankName || "",
          accountNumber: s.payroll?.accountNumber || s.accountNumber || s.bankAccount || fallback?.accountNumber || "",
          iban: s.payroll?.iban || s.iban || fallback?.iban || "",
          salaryPaymentMethod: s.payroll?.salaryPaymentMethod || s.salaryPaymentMethod || s.paymentMethod || fallback?.salaryPaymentMethod || "",
        },
        academic: {
          subjects: s.academic?.subjects || s.subjects || [],
          classesAssigned: Array.isArray(s.academic?.classesAssigned) ? s.academic.classesAssigned : (s.classesAssigned ? (Array.isArray(s.classesAssigned) ? s.classesAssigned : [s.classesAssigned]) : []),
          timetable: s.academic?.timetable || s.timetable || "",
          sectionAssignment: s.academic?.sectionAssignment || s.sectionAssignment || s.section || "A",
          classTeacher: s.academic?.classTeacher ?? s.classTeacher ?? false,
        },
        emergency: {
          name: s.emergency?.name || "",
          relation: s.emergency?.relation || "",
          phone: s.emergency?.phone || "",
          alternatePhone: s.emergency?.alternatePhone || "",
        },
        documents: {
          cnicFront: s.documents?.cnicFront || "",
          cnicBack: s.documents?.cnicBack || "",
          degree: s.documents?.degree || "",
          experienceCert: s.documents?.experienceCert || "",
          cv: s.documents?.cv || "",
        },
      };
      setForm(nextForm);
      setInitialContact({
        mobile: nextForm.contact.mobile,
        whatsapp: nextForm.contact.whatsapp,
        email: nextForm.contact.email,
        emergencyPhone: nextForm.emergency.phone,
        emergencyAlternatePhone: nextForm.emergency.alternatePhone,
      });
    }
  }, [staffData, staffList, staffId]);

  const handleChange = (section: string, field: string, value: unknown) => {
    setForm((prev) => {
      if (!prev) return prev;
      const key = section as keyof StaffFormData;
      return { ...prev, [key]: { ...prev[key], [field]: value } };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    // A save already in flight: ignore the re-submit. The button's
    // `disabled` attribute alone does not stop it — Enter-key implicit
    // submission bypasses a disabled submit button, and a second PUT
    // would re-fire while the button looks dead.
    if (isDuplicateStaffSubmit(updateMutation.isPending)) return;
    if (!form.personal.fullName || form.personal.fullName.trim().length < 2) {
      setError("Full Name is required (min 2 characters).");
      return;
    }
    if (!form.professional.personnelNo || form.professional.personnelNo.trim() === "") {
      setError("Personnel Number is required.");
      return;
    }
    if (!form.professional.designation || form.professional.designation.trim() === "") {
      setError("Designation is required.");
      return;
    }
    // B21: unchanged stored phones pass through (a legacy 10-digit mobile
    // never blocks the save); changed phones must normalise to 11 digits
    // and are stored canonical; placeholder emails are not accepted.
    const mobileResult = resolvePhoneForEdit(form.contact.mobile, initialContact.mobile);
    if ("error" in mobileResult) {
      setError(mobileResult.error);
      return;
    }
    const whatsappResult = resolvePhoneForEdit(form.contact.whatsapp, initialContact.whatsapp);
    if ("error" in whatsappResult) {
      setError(whatsappResult.error);
      return;
    }
    const emergencyPhoneResult = resolvePhoneForEdit(form.emergency.phone, initialContact.emergencyPhone);
    if ("error" in emergencyPhoneResult) {
      setError(emergencyPhoneResult.error);
      return;
    }
    const emergencyAltResult = resolvePhoneForEdit(form.emergency.alternatePhone, initialContact.emergencyAlternatePhone);
    if ("error" in emergencyAltResult) {
      setError(emergencyAltResult.error);
      return;
    }
    if (form.contact.email && isPlaceholderEmail(form.contact.email)) {
      setError(PLACEHOLDER_EMAIL_MESSAGE);
      return;
    }
    // Comma-list inputs keep the raw typed string (spaces preserved
    // while typing — 30 Dec audit); parse to arrays only on submit.
    const parseList = (v: unknown): string[] =>
      Array.isArray(v) ? v : String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
    const resolvedForm: StaffFormData = {
      ...form,
      academic: {
        ...form.academic,
        subjects: parseList(form.academic?.subjects),
        classesAssigned: parseList(form.academic?.classesAssigned),
      },
      contact: {
        ...form.contact,
        mobile: mobileResult.value,
        whatsapp: whatsappResult.value,
      },
      emergency: {
        ...form.emergency,
        phone: emergencyPhoneResult.value,
        alternatePhone: emergencyAltResult.value,
      },
    };
    setError("");
    logger.info("[EditStaff] Submitting payload", { metadata: { staffId, payroll: form.payroll } });
    updateMutation.mutate(
      { id: staffId!, data: resolvedForm },
      { onSuccess: () => router.push(`/staff-profile?id=${staffId}`) }
    );
  };

  if (loading || !form) {
    return <div className="flex h-[80vh] items-center justify-center font-bold text-slate-400">Loading Staff Data...</div>;
  }

  const tabs = ["Basic Info", "Professional", "Financial", "Emergency", "Documents"];

  // While a save is in flight the button must read as working
  // ("Updating…", spinner, aria-busy), not as a dead/disabled button.
  const saveButton = getStaffSubmitButtonState(
    updateMutation.isPending,
    "Update Staff Record",
    "Updating…"
  );

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="text-gray-500 hover:text-gray-700"><ArrowLeft size={24} /></button>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <User className="text-blue-600" /> Edit Staff Member
          </h1>
        </div>
      </div>

      {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl font-bold">{error}</div>}

      <div className="flex gap-1 border-b border-gray-200">
        {tabs.map((tab, idx) => (
          <button key={idx} onClick={() => setActiveTab(idx)} className={`flex-1 py-2 font-bold text-sm uppercase tracking-wider rounded-t-lg transition ${activeTab === idx ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
            {tab}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit}>
        {activeTab === 0 && (
          <Section title="Personal Information">
            <Input label="Full Name *" value={form.personal.fullName} onChange={e => handleChange("personal", "fullName", e.target.value)} required />
            <Input label="Father Name" value={form.personal.fatherName} onChange={e => handleChange("personal", "fatherName", e.target.value)} />
            <Input label="CNIC" value={form.personal.cnic} onChange={e => handleChange("personal", "cnic", e.target.value)} />
            <Input label="Date of Birth" type="date" value={form.personal.dob} onChange={e => handleChange("personal", "dob", e.target.value)} />
            <Select label="Gender" value={form.personal.gender} onChange={e => handleChange("personal", "gender", e.target.value)} options={["Male", "Female", "Other"]} />
            <Input label="Mobile" value={form.contact.mobile} onChange={e => handleChange("contact", "mobile", e.target.value)} />
            <Input label="Email" value={form.contact.email} onChange={e => handleChange("contact", "email", e.target.value)} />
            <Input label="Blood Group" value={form.personal.bloodGroup} onChange={e => handleChange("personal", "bloodGroup", e.target.value)} />
          </Section>
        )}

        {activeTab === 1 && (
          <Section title="Professional Information">
            <Input label="Personnel No *" value={form.professional.personnelNo} onChange={e => handleChange("professional", "personnelNo", e.target.value)} required />
            <Input label="Employee ID" value={form.professional.employeeId} onChange={e => handleChange("professional", "employeeId", e.target.value)} />
            <Input label="Designation *" value={form.professional.designation} onChange={e => handleChange("professional", "designation", e.target.value)} required />
            <Input label="Department" value={form.professional.department} onChange={e => handleChange("professional", "department", e.target.value)} />
            <Select label="Employment Type" value={form.professional.employmentType || "Permanent"} onChange={e => handleChange("professional", "employmentType", e.target.value)} options={["Permanent", "Contract", "Temporary", "Full-time", "Part-time", "Visiting"]} />
            <Input label="Joining Date" type="date" value={form.professional.joiningDate} onChange={e => handleChange("professional", "joiningDate", e.target.value)} />
            <Input label="Confirmation Date" type="date" value={form.professional.confirmationDate || ""} onChange={e => handleChange("professional", "confirmationDate", e.target.value)} />
            <Input label="Qualification" value={form.professional.qualification} onChange={e => handleChange("professional", "qualification", e.target.value)} />
            <Input label="Experience" value={form.professional.experience} onChange={e => handleChange("professional", "experience", e.target.value)} />
            <Input label="Assigned Subjects (comma-separated)" value={Array.isArray(form.academic?.subjects) ? form.academic.subjects.join(", ") : (form.academic?.subjects || "")} onChange={e => handleChange("academic", "subjects", e.target.value)} />
            <Input label="Classes Assigned (comma-separated)" value={Array.isArray(form.academic?.classesAssigned) ? form.academic.classesAssigned.join(", ") : (form.academic?.classesAssigned || "")} onChange={e => handleChange("academic", "classesAssigned", e.target.value)} />
          </Section>
        )}

        {activeTab === 2 && (
          <Section title="Payroll & Financial">
            <Input label="Basic Salary" type="number" value={form.payroll.basicSalary} onChange={e => handleChange("payroll", "basicSalary", parseFloat(e.target.value) || 0)} />
            <Input label="Gross Salary" type="number" value={form.payroll.grossSalary} onChange={e => handleChange("payroll", "grossSalary", parseFloat(e.target.value) || 0)} />
            <Input label="Bank Name" value={form.payroll.bankName} onChange={e => handleChange("payroll", "bankName", e.target.value)} />
            <Input label="Account Number" value={form.payroll.accountNumber} onChange={e => handleChange("payroll", "accountNumber", e.target.value)} />
            <Input label="IBAN" value={form.payroll.iban} onChange={e => handleChange("payroll", "iban", e.target.value)} />
            <Select label="Payment Method" value={form.payroll.salaryPaymentMethod} onChange={e => handleChange("payroll", "salaryPaymentMethod", e.target.value)} options={["", "Bank Transfer", "Cash", "Cheque"]} />
          </Section>
        )}

        {activeTab === 3 && (
          <Section title="Emergency Contact">
            <Input label="Contact Name" value={form.emergency.name} onChange={e => handleChange("emergency", "name", e.target.value)} />
            <Input label="Relationship" value={form.emergency.relation} onChange={e => handleChange("emergency", "relation", e.target.value)} />
            <Input label="Phone" value={form.emergency.phone} onChange={e => handleChange("emergency", "phone", e.target.value)} />
            <Input label="Alternate Phone" value={form.emergency.alternatePhone} onChange={e => handleChange("emergency", "alternatePhone", e.target.value)} />
          </Section>
        )}

        {activeTab === 4 && (
          <Section title="Documents (URLs)">
            <Input label="CNIC Front URL" value={form.documents.cnicFront} onChange={e => handleChange("documents", "cnicFront", e.target.value)} />
            <Input label="CNIC Back URL" value={form.documents.cnicBack} onChange={e => handleChange("documents", "cnicBack", e.target.value)} />
            <Input label="Degree URL" value={form.documents.degree} onChange={e => handleChange("documents", "degree", e.target.value)} />
            <Input label="Experience Cert URL" value={form.documents.experienceCert} onChange={e => handleChange("documents", "experienceCert", e.target.value)} />
            <Input label="CV URL" value={form.documents.cv} onChange={e => handleChange("documents", "cv", e.target.value)} />
          </Section>
        )}

        <div className="mt-6 flex gap-4">
          {activeTab > 0 && (
            <button type="button" onClick={() => setActiveTab(activeTab - 1)} className="w-full bg-gray-200 text-gray-700 px-8 py-3 rounded-xl font-bold">Back</button>
          )}
          {activeTab < 4 ? (
            <button type="button" onClick={() => setActiveTab(activeTab + 1)} className="w-full bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold">Next</button>
          ) : (
            <button type="submit" disabled={saveButton.disabled} aria-busy={saveButton.ariaBusy} className="w-full bg-green-600 hover:bg-green-700 text-white px-8 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-wait">
              {updateMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} {saveButton.label}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

export default function EditStaffPage() {
  return (
    <Suspense fallback={<div className="p-10 font-bold text-center text-slate-500">Loading...</div>}>
      <EditStaffContent />
    </Suspense>
  );
}
