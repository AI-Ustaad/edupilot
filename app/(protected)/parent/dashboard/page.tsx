"use client";
import { useParentLang } from "@/hooks/useParentLang";
import Link from "next/link";
import { GraduationCap, Calendar, Clock, Loader2, AlertCircle, Users } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";

// 🚀 Layered Architecture Hook
import { useParentDashboard } from "@/hooks/useParents";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

export default function ParentDashboard() {
  const { t: tr } = useParentLang();
  // 1. Fetch Live Parent Dashboard Data
  const { data: children = [], isLoading, error } = useParentDashboard();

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
        <p>Failed to load dashboard data.</p>
      </div>
    );
  }

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <h1 className="text-3xl font-black ep-gradient-text">{tr("Parent Dashboard","والدین ڈیش بورڈ")}</h1>
        <p className="text-gray-500">Welcome! Here is an overview of your children.</p>

        {children.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
            <Users size={48} className="text-gray-300" />
            <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {children.map((child: any, idx: number) => (
              <div key={child.id || idx} className="bg-white p-6 rounded-2xl border shadow-sm space-y-4">
                {/* Batch 3 item 4: card header opens the child profile
                    (previously the card click did nothing). */}
                <Link href={`/parent/child/${child.student?.id}`} className="flex items-center gap-4 border-b pb-4 group">
                  <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center">
                    <GraduationCap className="text-blue-600" size={24} />
                  </div>
                  <div>
                    <h2 className="text-lg font-black text-gray-900 group-hover:text-blue-700">{child.student?.fullName || "N/A"}</h2>
                    <p className="text-xs text-gray-500 font-bold">{formatClassSectionLabel(child.student?.classGrade, child.student?.section) || "N/A"} | Roll: {child.student?.rollNumber || "N/A"}</p>
                  </div>
                </Link>
                
                <div className={`grid gap-4 text-center ${child.nextExam ? "grid-cols-3" : "grid-cols-2"}`}>
                  <div>
                    <div className="bg-green-50 text-green-600 p-2 rounded-xl inline-block mb-1"><Clock size={16} /></div>
                    <p className="text-gray-500 font-bold text-[10px] uppercase">
                      {child.todayAttendance && child.todayAttendance !== "Not marked"
                        ? "Today"
                        : child.latestAttendance?.date
                          ? `Latest • ${child.latestAttendance.date.split("-").reverse().join("-")}`
                          : "Today"}
                    </p>
                    <p className="text-sm font-black text-gray-900">
                      {child.todayAttendance && child.todayAttendance !== "Not marked"
                        ? child.todayAttendance
                        : child.latestAttendance?.status || "Not marked"}
                    </p>
                    {child.attendanceSummary && (
                      <p className="text-[11px] text-gray-500 font-bold">
                        Attendance{" "}
                        {child.attendanceSummary.percentage === null
                          ? "— (no marked days)"
                          : `${child.attendanceSummary.percentage}% (${child.attendanceSummary.present}/${child.attendanceSummary.marked} marked days)`}
                      </p>
                    )}
                  </div>
                  <div>
                    <div className="bg-red-50 text-red-600 p-2 rounded-xl inline-block mb-1"><GraduationCap size={16} /></div>
                    <p className="text-gray-500 font-bold text-[10px] uppercase">Fees Due</p>
                    <p className="text-sm font-black text-gray-900">Rs. {child.recentFee?.status?.toLowerCase() === 'pending' ? (child.recentFee.amountDue || child.recentFee.amount || 5000) : 0}</p>
                  </div>
                  {child.nextExam && (
                    <div>
                      <div className="bg-blue-50 text-blue-600 p-2 rounded-xl inline-block mb-1"><Calendar size={16} /></div>
                      <p className="text-gray-500 font-bold text-[10px] uppercase">Next Quiz</p>
                      <p className="text-sm font-black text-gray-900">{child.nextExam.subject || child.nextExam.title || "—"}</p>
                      <p className="text-[11px] text-gray-500 font-bold">{child.nextExam.dueDate || ""}</p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t">
                  <Link href={`/parent/child/${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">View Profile</Link>
                  <Link href={`/parent/attendance?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Attendance</Link>
                  <Link href={`/parent/results?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Results</Link>
                  <Link href={`/parent/fees?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Fees</Link>
                  <Link href={`/parent/transport?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Transport</Link>
                  <Link href={`/parent/timetable?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Timetable</Link>
                  <Link href={`/parent/homework?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Homework</Link>
                  <Link href={`/parent/health?studentId=${child.student?.id}`} className="text-xs font-bold text-blue-600 hover:underline">Health</Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
