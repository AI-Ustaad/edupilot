"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import { 
  Loader2, 
  UserPlus, 
  Search, 
  Users, 
  Phone, 
  Mail, 
  Heart, 
  ShieldCheck, 
  GraduationCap, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp, 
  Filter,
  UserCheck,
  Send,
  Trash2,
  KeyRound,
  X,
} from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useStudents } from "@/hooks/useStudents";
import { useParents, useCreateParent, useDeleteParent, useResetParentPassword } from "@/hooks/useParents";
import { TableSkeleton } from "@/components/ui/skeleton/TableSkeleton";
import { useToast } from "@/components/ToastProvider";
import WhatsAppButton from "@/components/gap/WhatsAppButton";
import { WA_TEMPLATES } from "@/lib/gap/core";
import {
  resolvePhoneForEdit,
  resolvePhoneForParentCreate,
  isPlaceholderEmail,
  isValidEmailAddress,
  PLACEHOLDER_EMAIL_MESSAGE,
} from "@/lib/validation/contact";

/**
 * Stat count that shows a skeleton placeholder while the directory
 * is loading instead of flashing "0" from the empty default list.
 * The loaded value and its styling are exactly as before.
 */
function CountValue({ loading, value, className }: { loading: boolean; value: number; className: string }) {
  if (loading) {
    return (
      <p className={className} aria-label="Loading">
        <span className="inline-block h-6 w-10 rounded-md bg-gray-200 align-middle animate-pulse motion-reduce:animate-none" aria-hidden="true" />
      </p>
    );
  }
  return <p className={className}>{value}</p>;
}

export default function ManageParents() {
  const { data: students = [], isLoading: studentsLoading } = useStudents();
  const { data: parentsList = [], isLoading: parentsLoading } = useParents();
  const createParentMutation = useCreateParent();
  const deleteParentMutation = useDeleteParent();
  const resetPasswordMutation = useResetParentPassword();
  // Portal account pending deletion in the confirm modal. Guardian rows
  // ("Student Guardian Record") are synthetic ids aggregated from student
  // admission profiles, not parent documents — they never get a delete
  // button, so this state only ever holds a Registered Portal User.
  const [parentToDelete, setParentToDelete] = useState<any | null>(null);
  // Item 9: portal account whose password is being reset, plus the
  // admin-entered new password (never a generated/returned secret).
  // Both password fields are cleared whenever the dialog closes.
  const [parentToReset, setParentToReset] = useState<any | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const { showToast } = useToast();

  const [search, setSearch] = useState("");
  const [accountTypeFilter, setAccountTypeFilter] = useState("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState({ fullName: "", email: "", password: "", phone: "", studentIds: [] as string[] });
  // Phone the form was pre-filled from via "Invite to Portal" (null = fresh
  // create). B21 edit rule: an unchanged stored phone — including a legacy
  // 10-digit number — passes through untouched and never blocks the save.
  const [prefilledPhone, setPrefilledPhone] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B21 shared validation: a freshly typed phone must normalise to a
    // valid 11-digit number and is stored canonical — EXCEPT when it is
    // the stored guardian phone of a linked student (the number exactly
    // as recorded in the directory, e.g. legacy 10-digit 0303341057):
    // that number is already on file, so it passes through unchanged by
    // the edit rule and never blocks creating the portal account. A
    // pre-filled guardian phone is judged by the edit rule; placeholder
    // emails are rejected.
    const linkedGuardianPhones = form.studentIds
      .map((id) => students.find((s: any) => s.id === id))
      .map(
        (s: any) =>
          s?.guardianPhone ||
          s?.guardian?.phone ||
          s?.phone ||
          s?.emergencyContactPhone ||
          "",
      )
      .filter(Boolean);
    const phoneResult =
      prefilledPhone !== null
        ? resolvePhoneForEdit(form.phone, prefilledPhone)
        : resolvePhoneForParentCreate(form.phone, linkedGuardianPhones);
    if ("error" in phoneResult) {
      showToast(phoneResult.error, "error");
      return;
    }
    // Login email is REQUIRED (feature #2 follow-up, 8 Dec 2026): the
    // portal account cannot be created without it, and parent alerts
    // need it. The input is already marked required + type=email and the
    // server schema (RegisterParentSchema) returns 400 without a valid
    // email — these explicit toasts give the same message in plain
    // words instead of a generic browser bubble.
    if (!form.email.trim()) {
      showToast("Login email is required to create the parent portal account.", "error");
      return;
    }
    if (!isValidEmailAddress(form.email)) {
      showToast("Please enter a valid login email address.", "error");
      return;
    }
    if (isPlaceholderEmail(form.email)) {
      showToast(PLACEHOLDER_EMAIL_MESSAGE, "error");
      return;
    }
    createParentMutation.mutate(
      { ...form, phone: phoneResult.value },
      {
        onSuccess: () => {
          setForm({ fullName: "", email: "", password: "", phone: "", studentIds: [] });
          setPrefilledPhone(null);
          setIsFormOpen(false);
        },
      },
    );
  };

  const toggleStudent = (id: string) => {
    setForm(prev => ({
      ...prev,
      studentIds: prev.studentIds.includes(id) ? prev.studentIds.filter(s => s !== id) : [...prev.studentIds, id]
    }));
  };

  const handleInviteGuardian = (parent: any) => {
    const studentIds = (parent.students || []).map((s: any) => s.id);
    const cleanName = parent.fullName || "Parent";
    // T6: never invent a login email for a guardian. When none is on
    // file the field is left blank for the admin to enter.
    const defaultEmail = parent.email && parent.email !== "—" ? parent.email : "";
    const defaultPhone = parent.phone && parent.phone !== "—" ? parent.phone : "";
    setForm({
      fullName: cleanName,
      email: defaultEmail,
      password: "", // Audit 31: never prefill a known default password
      phone: defaultPhone,
      studentIds,
    });
    // Remember the guardian phone this form was pre-filled from: on submit
    // the B21 edit rule applies, so an unchanged legacy number is not
    // rejected. Cleared on a successful create.
    setPrefilledPhone(defaultPhone || null);
    setIsFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeResetDialog = () => {
    setParentToReset(null);
    setResetPassword("");
    setResetPasswordConfirm("");
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentToReset) return;
    if (resetPassword.length < 6) {
      showToast("Password must be at least 6 characters.", "error");
      return;
    }
    if (resetPassword !== resetPasswordConfirm) {
      showToast("Passwords do not match.", "error");
      return;
    }
    resetPasswordMutation.mutate(
      { parentId: parentToReset.id, password: resetPassword },
      { onSuccess: () => closeResetDialog() },
    );
  };

  // Filter parents and guardians
  const filteredParents = parentsList.filter((p: any) => {
    const q = search.toLowerCase().trim();
    const matchesSearch = !q ||
      p.fullName?.toLowerCase().includes(q) ||
      p.email?.toLowerCase().includes(q) ||
      p.phone?.toLowerCase().includes(q) ||
      p.students?.some((s: any) => 
        s.name?.toLowerCase().includes(q) || 
        s.classGrade?.toLowerCase().includes(q) ||
        s.section?.toLowerCase().includes(q)
      );

    const matchesType = accountTypeFilter === "all" || 
      (accountTypeFilter === "portal" && p.accountType === "Registered Portal User") ||
      (accountTypeFilter === "guardian" && p.accountType === "Student Guardian Record");

    return matchesSearch && matchesType;
  });

  const portalAccountsCount = parentsList.filter((p: any) => p.accountType === "Registered Portal User").length;
  const guardianRecordsCount = parentsList.length - portalAccountsCount;

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.manage]}>
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2.5">
              <Heart className="text-rose-500" size={28} /> Parents & Guardians Directory
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Browse guardian records and manage parent portal login credentials.
            </p>
          </div>
          
          <button
            onClick={() => setIsFormOpen(!isFormOpen)}
            className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 transition shadow-sm text-sm"
          >
            <UserPlus size={16} />
            {isFormOpen ? "Close Form" : "Add Parent Portal Account"}
            {isFormOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
              <Users size={22} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase">Total Contacts</p>
              <CountValue loading={parentsLoading} value={parentsList.length} className="text-xl font-black text-gray-900" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="p-3 bg-green-50 text-green-600 rounded-xl">
              <ShieldCheck size={22} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase">Portal Accounts</p>
              <CountValue loading={parentsLoading} value={portalAccountsCount} className="text-xl font-black text-green-600" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
              <GraduationCap size={22} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase">Student Guardians</p>
              <CountValue loading={parentsLoading} value={guardianRecordsCount} className="text-xl font-black text-purple-600" />
            </div>
          </div>
        </div>

        {/* Expandable Add Parent Account Form */}
        {isFormOpen && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }} 
            animate={{ opacity: 1, height: "auto" }}
            className="bg-white border-2 border-blue-100 rounded-2xl p-6 shadow-md space-y-5"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <UserPlus size={20} className="text-blue-600" /> Create Parent Login Account
              </h2>
              <span className="text-xs text-blue-600 bg-blue-50 font-bold px-2.5 py-1 rounded-full">
                Portal Access
              </span>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Full Name *</label>
                  <input 
                    placeholder="e.g. Muhammad Aslam" 
                    value={form.fullName} 
                    onChange={e => setForm({...form, fullName: e.target.value})} 
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none" 
                    required 
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Login Email *</label>
                  <input 
                    type="email" 
                    placeholder="parent@yourschool.edu.pk" 
                    value={form.email} 
                    onChange={e => setForm({...form, email: e.target.value})} 
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none" 
                    required 
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Password *</label>
                  <input 
                    type="password" 
                    placeholder="••••••••" 
                    value={form.password} 
                    onChange={e => setForm({...form, password: e.target.value})} 
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none" 
                    required 
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Phone Number</label>
                  <input 
                    placeholder="+92 300 1234567" 
                    value={form.phone} 
                    onChange={e => setForm({...form, phone: e.target.value})} 
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none" 
                  />
                </div>
              </div>

              <div className="border border-gray-200 bg-gray-50 rounded-xl p-4">
                <label className="font-bold text-gray-800 text-sm mb-1 block">Link Enrolled Students</label>
                <p className="text-xs text-gray-500 mb-2">Select one or more students whose reports and fees this parent can view.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto bg-white p-3 border border-gray-200 rounded-lg">
                  {studentsLoading ? (
                    <p className="text-gray-400 text-sm italic p-2 col-span-3 text-center">
                      <Loader2 className="animate-spin inline mr-2" size={14} /> Loading students...
                    </p>
                  ) : students.length === 0 ? (
                    <p className="text-gray-400 text-sm italic p-2 col-span-3">No students found.</p>
                  ) : (
                    students.map((s: any) => (
                      <label key={s.id} className="flex items-center gap-2 p-1.5 hover:bg-gray-50 rounded cursor-pointer text-xs">
                        <input 
                          type="checkbox" 
                          checked={form.studentIds.includes(s.id)} 
                          onChange={() => toggleStudent(s.id)} 
                          className="w-3.5 h-3.5 text-blue-600 rounded" 
                        />
                        <span className="text-gray-800 font-medium truncate">
                          {s.fullName || s.name}
                          <span className="text-[10px] text-gray-400 ml-1">({s.classGrade})</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-bold hover:bg-gray-50 transition"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={createParentMutation.isPending} 
                  className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl flex items-center justify-center gap-2 font-bold transition disabled:opacity-50 text-sm shadow-sm"
                >
                  {createParentMutation.isPending ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                  Create Account
                </button>
              </div>
            </form>
          </motion.div>
        )}

        {/* Filters */}
        <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-200 flex flex-wrap gap-4 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search by Parent Name, Phone, Email, or Child Name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-11 pr-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 text-gray-900 transition text-sm outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter size={18} className="text-gray-400" />
            <select
              value={accountTypeFilter}
              onChange={(e) => setAccountTypeFilter(e.target.value)}
              className="border border-gray-300 rounded-xl px-3 py-2.5 font-medium bg-gray-50 focus:ring-2 focus:ring-blue-500 outline-none text-sm"
            >
              <option value="all">All Contacts</option>
              <option value="portal">Registered Portal Users</option>
              <option value="guardian">Student Guardian Records</option>
            </select>
          </div>
        </div>

        {/* Directory Table */}
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 font-bold text-gray-700 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Users size={18} /> Directory Roster
            </span>
            <span className="text-xs font-medium text-gray-500 bg-white px-3 py-1 rounded-full border">
              {parentsLoading ? (
                <span className="inline-block h-3.5 w-16 rounded bg-gray-200 align-middle animate-pulse motion-reduce:animate-none" aria-label="Loading" />
              ) : (
                <>{filteredParents.length} Contacts</>
              )}
            </span>
          </div>

          {parentsLoading ? (
            <div className="p-6"><TableSkeleton rows={8} cols={4} /></div>
          ) : filteredParents.length === 0 ? (
            <div className="p-12 text-center text-gray-400 font-medium">
              No parents or guardians found matching your criteria.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-white border-b border-gray-200 text-gray-600">
                  <tr>
                    <th className="p-4 font-bold">Guardian / Parent Name</th>
                    <th className="p-4 font-bold">Contact Details</th>
                    <th className="p-4 font-bold">Linked Children</th>
                    <th className="p-4 font-bold">Account Status</th>
                    <th className="p-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredParents.map((parent: any) => (
                    <tr key={parent.id} className="hover:bg-gray-50 transition-colors">
                      <td className="p-4">
                        <div className="font-bold text-gray-900 text-sm">
                          {parent.fullName}
                        </div>
                      </td>
                      <td className="p-4 text-xs space-y-1">
                        {parent.phone && parent.phone !== "—" && (
                          <div className="flex items-center gap-2 text-gray-700 font-medium">
                            <Phone size={13} className="text-gray-400" />
                            {parent.phone}
                            <WhatsAppButton phone={parent.phone} label="WhatsApp"
                              message={WA_TEMPLATES.result("School", parent.students?.[0]?.name || parent.fullName)} />
                          </div>
                        )}
                        {parent.email && parent.email !== "—" && (
                          <div className="flex items-center gap-1.5 text-gray-500 font-mono text-[11px]">
                            <Mail size={13} className="text-gray-400" />
                            {parent.email}
                          </div>
                        )}
                        {(!parent.phone || parent.phone === "—") && (!parent.email || parent.email === "—") && (
                          <span className="text-gray-400 italic">No contact details</span>
                        )}
                      </td>
                      <td className="p-4">
                        {parent.students && parent.students.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {parent.students.map((st: any) => (
                              <span 
                                key={st.id} 
                                className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 text-xs px-2.5 py-0.5 rounded-full font-medium"
                              >
                                <GraduationCap size={12} />
                                {st.name}
                                {st.classGrade && (
                                  <span className="text-[10px] bg-blue-200 text-blue-800 px-1 rounded ml-0.5 font-bold">
                                    {st.classGrade}{st.section ? `-${st.section}` : ""}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-gray-400 text-xs italic">No linked students</span>
                        )}
                      </td>
                      <td className="p-4">
                        {parent.accountType === "Registered Portal User" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-green-700 bg-green-50 border border-green-200 px-2.5 py-1 rounded-full">
                            <CheckCircle2 size={13} /> Portal Account
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600 bg-gray-100 border border-gray-200 px-2.5 py-1 rounded-full">
                            Student Guardian Record
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-right">
                        {parent.accountType === "Registered Portal User" ? (
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-xs text-gray-400 font-medium italic">Active</span>
                            <RequirePermission permissions={[PERMISSIONS.parents.update]}>
                              <button
                                onClick={() => setParentToReset(parent)}
                                title="Reset Password"
                                className="bg-amber-50 hover:bg-amber-100 text-amber-600 px-2.5 py-2 rounded-lg transition inline-flex items-center gap-1.5 text-xs font-bold"
                              >
                                <KeyRound size={15} /> Reset Password
                              </button>
                            </RequirePermission>
                            <RequirePermission permissions={[PERMISSIONS.parents.delete]}>
                              <button
                                onClick={() => setParentToDelete(parent)}
                                title="Delete this portal account"
                                className="bg-red-50 hover:bg-red-100 text-red-500 p-2 rounded-lg transition"
                              >
                                <Trash2 size={15} />
                              </button>
                            </RequirePermission>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleInviteGuardian(parent)}
                            className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition shadow-2xs"
                            title="Provision parent login account"
                          >
                            <Send size={13} /> Invite to Portal
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {parentToReset && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-parent-password-title"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <KeyRound size={24} />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between items-center mb-1">
                    <h3 id="reset-parent-password-title" className="text-lg font-black text-gray-900">
                      Reset Password
                    </h3>
                    <button
                      type="button"
                      onClick={closeResetDialog}
                      disabled={resetPasswordMutation.isPending}
                      className="text-gray-400 hover:text-gray-600 p-1 rounded-lg transition"
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <p className="text-sm text-gray-600 leading-relaxed">
                    Set a new password for{" "}
                    <span className="font-bold text-gray-900">{parentToReset.fullName}</span>
                    {parentToReset.email && parentToReset.email !== "—" ? (
                      <> (<span className="font-mono text-xs">{parentToReset.email}</span>)</>
                    ) : null}
                    . Their current password will stop working and existing
                    sessions will be signed out. Share the new password with
                    the parent directly.
                  </p>
                </div>
              </div>

              <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">New Password *</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none"
                    required
                    minLength={6}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Confirm New Password *</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Repeat the new password"
                    value={resetPasswordConfirm}
                    onChange={(e) => setResetPasswordConfirm(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 bg-gray-50 text-sm outline-none"
                    required
                    minLength={6}
                  />
                  {resetPasswordConfirm && resetPassword !== resetPasswordConfirm && (
                    <p className="text-xs text-red-600 font-medium mt-1.5">Passwords do not match.</p>
                  )}
                </div>
                <div className="flex justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={closeResetDialog}
                    disabled={resetPasswordMutation.isPending}
                    className="px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-bold hover:bg-gray-50 transition disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      resetPasswordMutation.isPending ||
                      resetPassword.length < 6 ||
                      resetPassword !== resetPasswordConfirm
                    }
                    className="bg-amber-600 hover:bg-amber-700 text-white px-5 py-2.5 rounded-xl flex items-center justify-center gap-2 font-bold transition disabled:opacity-50 text-sm shadow-sm"
                  >
                    {resetPasswordMutation.isPending ? <Loader2 className="animate-spin" size={16} /> : <KeyRound size={16} />}
                    Reset Password
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <ConfirmDeleteModal
          isOpen={!!parentToDelete}
          title="Delete Parent Account"
          description="Are you sure you want to delete this parent portal account? It will be removed from the Parents directory and will no longer be able to view linked students."
          itemName={parentToDelete ? parentToDelete.fullName : undefined}
          isDeleting={deleteParentMutation.isPending}
          onConfirm={() => {
            if (!parentToDelete) return;
            deleteParentMutation.mutate(parentToDelete.id, {
              onSettled: () => setParentToDelete(null),
            });
          }}
          onCancel={() => setParentToDelete(null)}
        />
      </div>
    </RequirePermission>
  );
}
