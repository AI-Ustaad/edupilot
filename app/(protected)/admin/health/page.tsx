// app/(protected)/admin/health/page.tsx
// Admin health directory (Top 10 feature #4): every student with blood
// group, allergies and emergency contacts at a glance. Clicking a student
// opens their profile, where the full record can be edited.
"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { HeartPulse, Loader2, AlertCircle, Search, ArrowRight } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useHealthDirectory } from "@/hooks/useHealth";
import { TableSkeleton } from "@/components/Skeletons";

export default function HealthDirectoryPage() {
  const { data: students = [], isLoading, isError } = useHealthDirectory();
  const [searchTerm, setSearchTerm] = useState("");
  const [onlyAllergies, setOnlyAllergies] = useState(false);

  const filtered = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return (students as any[])
      .filter((s) => {
        if (onlyAllergies && (s.allergyCount || 0) === 0 && (s.chronicConditions?.length || 0) === 0) return false;
        if (!term) return true;
        return (
          String(s.studentName || "").toLowerCase().includes(term) ||
          String(s.rollNumber || "").toLowerCase().includes(term) ||
          String(s.classGrade || "").toLowerCase().includes(term)
        );
      })
      .sort((a, b) => String(a.studentName || "").localeCompare(String(b.studentName || "")));
  }, [students, searchTerm, onlyAllergies]);

  const withRecord = (students as any[]).filter((s) => s.hasRecord).length;

  return (
    <RequirePermission permissions={[PERMISSIONS.health.view]}>
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <HeartPulse className="text-red-500" size={28} /> Health Records
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {withRecord} of {(students as any[]).length} students have a saved health record. The rest show what is
            already on their student file.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Search by student name, roll number, or class..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-bold text-gray-700 bg-white border border-gray-200 rounded-xl px-4 py-2.5 cursor-pointer">
            <input type="checkbox" checked={onlyAllergies} onChange={(e) => setOnlyAllergies(e.target.checked)} />
            Allergies / conditions only
          </label>
        </div>

        {isLoading ? (
          <TableSkeleton />
        ) : isError ? (
          <div className="p-8 text-center text-red-500 flex flex-col items-center gap-2">
            <AlertCircle size={32} /> Failed to load health records.
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-gray-400 font-medium bg-white border border-gray-200 rounded-2xl">
            No students match.
          </div>
        ) : (
          <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 border-b text-gray-500">
                  <tr>
                    <th className="p-3">Student</th>
                    <th className="p-3">Class</th>
                    <th className="p-3">Blood Group</th>
                    <th className="p-3">Allergies</th>
                    <th className="p-3">Conditions</th>
                    <th className="p-3">Emergency Contact</th>
                    <th className="p-3">Record</th>
                    <th className="p-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((s: any) => (
                    <tr key={s.studentId} className="hover:bg-gray-50">
                      <td className="p-3 font-bold text-gray-900">{s.studentName}</td>
                      <td className="p-3 text-gray-600">
                        {s.classGrade} {s.section ? `(${s.section})` : ""} • Roll {s.rollNumber || "—"}
                      </td>
                      <td className="p-3">
                        {s.bloodGroup ? (
                          <span className="font-bold px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-700">{s.bloodGroup}</span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="p-3 text-gray-700">{s.allergies?.join(", ") || "—"}</td>
                      <td className="p-3 text-gray-700">{s.chronicConditions?.join(", ") || "—"}</td>
                      <td className="p-3 text-gray-700">
                        {s.emergencyContacts?.[0] ? `${s.emergencyContacts[0].name} • ${s.emergencyContacts[0].phone}` : "—"}
                      </td>
                      <td className="p-3">
                        <span className={`font-bold px-2 py-0.5 rounded-full text-xs ${s.hasRecord ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                          {s.hasRecord ? "Saved" : "From file"}
                        </span>
                      </td>
                      <td className="p-3">
                        <Link href={`/student-profile?id=${s.studentId}`} className="text-blue-600 hover:underline font-bold inline-flex items-center gap-1">
                          Open <ArrowRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
