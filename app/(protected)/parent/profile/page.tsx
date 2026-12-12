// app/(protected)/parent/profile/page.tsx
// Batch 3 item 3 — parent profile/settings. Shows the signed-in
// parent's own account fields and linked children (from
// GET /api/v1/parents/profile, session-scoped server-side) and lets
// the parent change their own password with current-password
// reauthentication (lib/auth/change-password.ts — passwords go only
// to Firebase Auth, never to our API).
"use client";
import { useState } from "react";
import Link from "next/link";
import {
  UserCircle,
  Mail,
  Phone,
  GraduationCap,
  Loader2,
  AlertCircle,
  Lock,
  CheckCircle2,
} from "lucide-react";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentProfile } from "@/hooks/useParents";
import { changeOwnPassword } from "@/lib/auth/change-password";

function ChangePasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }
    setSubmitting(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setError(err?.message || "Could not change your password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label htmlFor="current-password" className="block text-xs font-bold text-gray-500 uppercase mb-1">
          Current password
        </label>
        <input
          id="current-password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="new-password" className="block text-xs font-bold text-gray-500 uppercase mb-1">
          New password
        </label>
        <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
          minLength={6}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="confirm-password" className="block text-xs font-bold text-gray-500 uppercase mb-1">
          Confirm new password
        </label>
        <input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          minLength={6}
          className={inputClass}
        />
      </div>
      {error && (
        <p className="text-sm font-medium text-red-600 flex items-center gap-1.5">
          <AlertCircle size={16} /> {error}
        </p>
      )}
      {success && (
        <p className="text-sm font-medium text-green-600 flex items-center gap-1.5">
          <CheckCircle2 size={16} /> Password changed successfully.
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center gap-2 bg-blue-600 text-white text-sm font-bold px-4 py-2 rounded-xl hover:bg-blue-700 disabled:opacity-60"
      >
        {submitting ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
        Change password
      </button>
    </form>
  );
}

export default function ParentProfilePage() {
  const { data: profile, isLoading, error } = useParentProfile();

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load your profile.</p>
      </div>
    );
  }

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <UserCircle className="text-blue-600" size={28} /> My Profile
        </h1>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-3">
          <h2 className="text-lg font-black text-gray-900">{profile.name || "—"}</h2>
          <p className="text-sm text-gray-600 flex items-center gap-2">
            <Mail size={16} className="text-gray-400" /> {profile.email || "—"}
          </p>
          <p className="text-sm text-gray-600 flex items-center gap-2">
            <Phone size={16} className="text-gray-400" /> {profile.phone || "—"}
          </p>
          <p className="text-xs text-gray-400 font-medium">
            To update your name, email, or phone, please contact school administration.
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-black text-gray-900">Linked Children</h2>
          {profile.children.length === 0 ? (
            <p className="text-sm text-gray-400 font-medium">
              No children linked to your account yet. Please contact school administration.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {profile.children.map((child) => (
                <li key={child.id} className="py-3">
                  <Link href={`/parent/child/${child.id}`} className="flex items-center gap-3 group">
                    <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center shrink-0">
                      <GraduationCap className="text-blue-600" size={20} />
                    </div>
                    <div>
                      <p className="font-bold text-gray-900 group-hover:text-blue-700">{child.fullName || "—"}</p>
                      <p className="text-xs text-gray-500 font-bold">
                        {formatClassSectionLabel(child.classGrade, child.section) || "Class —"} | Roll:{" "}
                        {child.rollNumber ?? "—"}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
            <Lock size={20} className="text-gray-500" /> Change Password
          </h2>
          <ChangePasswordForm />
        </div>
      </div>
    </RequirePermission>
  );
}
