// app/(protected)/teacher/health/page.tsx
// Teacher class health view (Top 10 feature #4): essential health info
// (blood group, allergies, chronic conditions, emergency contacts) for
// students in the teacher's own assigned classes ONLY. No doctor details,
// no medical notes — the teacher API does not return them.
"use client";
import { useMemo, useState } from "react";
import { HeartPulse, Loader2, AlertCircle, Search, Users } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useTeacherHealth } from "@/hooks/useHealth";
import HealthRecordCard from "@/components/health/HealthRecordCard";
import { TableSkeleton } from "@/components/Skeletons";

export default function TeacherHealthPage() {
  const { data: entries = [], isLoading, isError } = useTeacherHealth();
  const [searchTerm, setSearchTerm] = useState("");
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const filtered = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return (entries as any[]).filter((e) => {
      if (onlyFlagged && (e.allergies?.length || 0) === 0 && (e.chronicConditions?.length || 0) === 0) return false;
      if (!term) return true;
      return (
        String(e.studentName || "").toLowerCase().includes(term) ||
        String(e.classGrade || "").toLowerCase().includes(term)
      );
    });
  }, [entries, searchTerm, onlyFlagged]);

  return (
    <RequirePermission permissions={[PERMISSIONS.health.view]}>
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <HeartPulse className="text-red-500" size={28} /> Class Health
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Essential health information for students in your classes — allergies and conditions to watch for, and
            who to call in an emergency.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Search by student name or class..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-bold text-gray-700 bg-white border border-gray-200 rounded-xl px-4 py-2.5 cursor-pointer">
            <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />
            Allergies / conditions only
          </label>
        </div>

        {isLoading ? (
          <TableSkeleton />
        ) : isError ? (
          <div className="p-8 text-center text-red-500 flex flex-col items-center gap-2">
            <AlertCircle size={32} /> Failed to load class health information.
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
            <Users size={48} className="text-gray-300" />
            <p className="font-medium">
              {(entries as any[]).length === 0
                ? "No students in your assigned classes yet."
                : "No students match."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((e: any) => (
              <div key={e.studentId} className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="font-black text-gray-900">{e.studentName}</h2>
                    <p className="text-xs text-gray-500 font-bold uppercase">
                      {e.classGrade} {e.section ? `(${e.section})` : ""} • Roll {e.rollNumber || "—"}
                    </p>
                  </div>
                </div>
                <HealthRecordCard record={e} />
              </div>
            ))}
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
