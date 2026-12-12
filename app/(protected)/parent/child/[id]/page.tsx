// app/(protected)/parent/child/[id]/page.tsx
// Batch 3 item 4 — child profile, reached from the dashboard child
// card (which previously did nothing on click) and the profile page's
// linked-children list. The API only ever returns the session
// parent's own linked child; any other ID answers 404 and this page
// shows a plain not-found state.
"use client";
import Link from "next/link";
import {
  GraduationCap,
  Loader2,
  AlertCircle,
  HeartPulse,
  Phone,
  Mail,
  User,
  Wallet,
  CalendarCheck,
  Award,
  ArrowLeft,
} from "lucide-react";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentChild } from "@/hooks/useParents";

export default function ParentChildPage({ params }: { params: { id: string } }) {
  const { data: child, isLoading, error } = useParentChild(params.id);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error || !child || !child.id) {
    return (
      <div className="p-6 text-center text-gray-500 flex flex-col items-center gap-3">
        <AlertCircle size={32} className="text-gray-400" />
        <p className="font-medium">Child profile not found.</p>
        <Link
          href="/parent/dashboard"
          className="text-sm font-bold text-blue-600 hover:underline inline-flex items-center gap-1"
        >
          <ArrowLeft size={14} /> Back to dashboard
        </Link>
      </div>
    );
  }

  const health = child.healthSummary;
  const emergencyContacts = health?.emergencyContacts || [];

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <Link
          href="/parent/dashboard"
          className="text-sm font-bold text-blue-600 hover:underline inline-flex items-center gap-1"
        >
          <ArrowLeft size={14} /> Back to dashboard
        </Link>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex items-center gap-4">
          <div className="w-14 h-14 bg-blue-100 rounded-full flex items-center justify-center shrink-0">
            <GraduationCap className="text-blue-600" size={28} />
          </div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">{child.fullName || "—"}</h1>
            <p className="text-sm text-gray-500 font-bold">
              {formatClassSectionLabel(child.classGrade, child.section) || "Class —"} | Roll:{" "}
              {child.rollNumber ?? "—"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Link
            href={`/parent/fees?studentId=${child.id}`}
            className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-col items-center gap-1 hover:bg-gray-50"
          >
            <Wallet className="text-blue-600" size={22} />
            <span className="text-sm font-bold text-gray-800">Fees</span>
          </Link>
          <Link
            href={`/parent/attendance?studentId=${child.id}`}
            className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-col items-center gap-1 hover:bg-gray-50"
          >
            <CalendarCheck className="text-blue-600" size={22} />
            <span className="text-sm font-bold text-gray-800">Attendance</span>
          </Link>
          <Link
            href={`/parent/results?studentId=${child.id}`}
            className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-col items-center gap-1 hover:bg-gray-50"
          >
            <Award className="text-blue-600" size={22} />
            <span className="text-sm font-bold text-gray-800">Results</span>
          </Link>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-3">
          <h2 className="text-lg font-black text-gray-900">Guardian &amp; Emergency Contact</h2>
          {child.guardian.name || child.guardian.phone || child.emergencyContactPhone ? (
            <>
              {child.guardian.name && (
                <p className="text-sm text-gray-600 flex items-center gap-2">
                  <User size={16} className="text-gray-400" />
                  {child.guardian.name}
                  {child.guardian.relation ? ` (${child.guardian.relation})` : ""}
                </p>
              )}
              {child.guardian.phone && (
                <p className="text-sm text-gray-600 flex items-center gap-2">
                  <Phone size={16} className="text-gray-400" /> {child.guardian.phone}
                </p>
              )}
              {child.guardian.email && (
                <p className="text-sm text-gray-600 flex items-center gap-2">
                  <Mail size={16} className="text-gray-400" /> {child.guardian.email}
                </p>
              )}
              {child.emergencyContactPhone &&
                child.emergencyContactPhone !== child.guardian.phone && (
                  <p className="text-sm text-gray-600 flex items-center gap-2">
                    <Phone size={16} className="text-red-400" /> Emergency:{" "}
                    {child.emergencyContactPhone}
                  </p>
                )}
            </>
          ) : (
            <p className="text-sm text-gray-400 font-medium">
              No guardian contact on file. Please contact school administration to add it.
            </p>
          )}
          {emergencyContacts.length > 0 && (
            <ul className="pt-2 border-t border-gray-100 space-y-1">
              {emergencyContacts.map((c, i) => (
                <li key={`${c.phone}-${i}`} className="text-sm text-gray-600 flex items-center gap-2">
                  <Phone size={16} className="text-red-400" />
                  {c.name}
                  {c.relation ? ` (${c.relation})` : ""}: {c.phone}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-3">
          <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
            <HeartPulse size={20} className="text-red-500" /> Health Summary
          </h2>
          {health && (health.bloodGroup || health.allergies.length > 0 || health.chronicConditions.length > 0) ? (
            <ul className="text-sm text-gray-600 space-y-1">
              {health.bloodGroup && <li>Blood group: {health.bloodGroup}</li>}
              {health.allergies.length > 0 && <li>Allergies: {health.allergies.join(", ")}</li>}
              {health.chronicConditions.length > 0 && (
                <li>Conditions: {health.chronicConditions.join(", ")}</li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-gray-400 font-medium">
              No health information on file for this child yet.
            </p>
          )}
          <Link
            href={`/parent/health?studentId=${child.id}`}
            className="text-sm font-bold text-blue-600 hover:underline inline-block"
          >
            View full health record
          </Link>
        </div>
      </div>
    </RequirePermission>
  );
}
