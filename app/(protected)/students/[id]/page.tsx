"use client";
import { useState } from "react";
import { useStudent360, useDeleteStudent } from "@/hooks/useStudents";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ArrowLeft, UserCircle, GraduationCap, Wallet, Activity, ClipboardCheck, Pencil, Trash2, DollarSign } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import EditStudentModal from "@/components/students/EditStudentModal";
import CollectFeeModal, { type CollectFeeTarget } from "@/components/fees/CollectFeeModal";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { useToast } from "@/components/ToastProvider";
import { formatFeeHistoryDate } from "@/lib/date";
import { computeStudentAttendanceStats } from "@/lib/attendance/student-attendance";

export default function StudentProfilePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<CollectFeeTarget | null>(null);
  const deleteMutation = useDeleteStudent();
  const [confirmDelete, setConfirmDelete] = useState(false);
  
  // Fetch all student data (Profile, Attendance, Fees, Marks) in one single call
  const { data, isLoading, error } = useStudent360(params.id);

  const handleDeleteStudent = async () => {
    try {
      await deleteMutation.mutateAsync(params.id);
      setConfirmDelete(false);
      showToast("Student deleted successfully", "success");
      router.push("/students");
    } catch (err: any) {
      setConfirmDelete(false);
      showToast(extractErrorMessage(err, "Failed to delete student"), "error");
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[70vh]">
        <Loader2 className="animate-spin text-blue-600 mb-4" size={40} />
        <p className="text-gray-500 font-medium">Loading Student Profile...</p>
      </div>
    );
  }

  if (error || !data || !data.student) {
    return (
      <div className="p-8 text-center min-h-[70vh] flex flex-col items-center justify-center">
        <AlertTriangle className="mx-auto text-red-500 mb-4" size={48} />
        <h2 className="text-xl font-bold text-red-600">Student Not Found</h2>
        <p className="text-gray-500 mt-2 max-w-md">
                    We couldn&apos;t load the profile for this student. They may not exist in the database or there was a network error.
        </p>
        <button 
          onClick={() => router.push("/students")}
          className="mt-6 bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold flex items-center gap-2 transition"
        >
          <ArrowLeft size={18} /> Back to Students
        </button>
      </div>
    );
  }

  // Extract data safely
  const student = data?.student;
  const attendance = Array.isArray(data?.attendance)
    ? data.attendance
    : (data?.attendance?.records || []);
  // Item 5: attendance percentage from real records — (Present + Late) /
  // marked. Prefer the service-computed stats; fall back to computing
  // from the records themselves. No records -> null, never invented.
  const attendanceStats =
    !Array.isArray(data?.attendance) &&
    typeof data?.attendance?.percentage === "number"
      ? {
          present: data.attendance.present ?? 0,
          absent: data.attendance.absent ?? 0,
          late: data.attendance.late ?? 0,
          marked: data.attendance.marked ?? attendance.length,
          percentage: data.attendance.percentage as number | null,
        }
      : computeStudentAttendanceStats(attendance);
  const fees = Array.isArray(data?.fees)
    ? data.fees
    : (data?.fees?.records || []);
  const marks = Array.isArray(data?.marks)
    ? data.marks
    : (data?.marks?.exams || data?.marks?.records || []);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <button 
        onClick={() => router.push("/students")}
        className="text-gray-500 hover:text-gray-800 font-medium flex items-center gap-2 transition"
      >
        <ArrowLeft size={18} /> Back to Directory
      </button>

      {/* Header Card */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center gap-6">
        <div className="w-24 h-24 bg-blue-50 rounded-full flex items-center justify-center text-blue-600">
          <UserCircle size={64} />
        </div>
        <div className="flex-1">
          <h1 className="text-3xl font-black text-gray-900">{student.fullName || student.name}</h1>
          <div className="flex flex-wrap gap-4 mt-2 text-gray-600 font-medium">
            <span className="flex items-center gap-1"><GraduationCap size={16} /> Class: {student.classGrade} - {student.section}</span>
            <span className="flex items-center gap-1"><UserCircle size={16} /> Roll No: {student.rollNumber || "N/A"}</span>
            <span className="flex items-center gap-1"><Activity size={16} /> Guardian: {student.guardianName || student.fatherName || "N/A"}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <RequirePermission permissions={[PERMISSIONS.students.update]}>
            <button
              onClick={() => setIsEditModalOpen(true)}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition shadow-sm"
            >
              <Pencil size={16} /> Edit Student
            </button>
          </RequirePermission>
          <RequirePermission permissions={[PERMISSIONS.students.delete]}>
            <button
              onClick={() => setConfirmDelete(true)}
              className="bg-red-50 hover:bg-red-100 text-red-600 px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition border border-red-200"
            >
              <Trash2 size={16} /> Delete
            </button>
          </RequirePermission>
        </div>
      </div>

      <EditStudentModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        student={{ id: params.id, ...student }}
      />

      {/* Grid Layout for Data */}
      <div className="grid md:grid-cols-2 gap-6">
        
        {/* Attendance Card */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <ClipboardCheck className="text-blue-600" /> Recent Attendance
          </h3>
          {attendanceStats.percentage !== null && attendanceStats.marked > 0 ? (
            <div className="mb-4 flex items-baseline gap-2">
              <span className="text-3xl font-black text-gray-900">{attendanceStats.percentage}%</span>
              <span className="text-sm text-gray-500 font-medium">
                attendance — {attendanceStats.present} of {attendanceStats.marked} marked day{attendanceStats.marked === 1 ? "" : "s"} present or late
                {attendanceStats.absent > 0 ? ` • ${attendanceStats.absent} absent` : ""}
                {attendanceStats.late > 0 ? ` • ${attendanceStats.late} late` : ""}
              </span>
            </div>
          ) : (
            <p className="mb-4 text-sm text-gray-400 font-medium">Attendance percentage unavailable — no attendance marked yet.</p>
          )}
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {attendance.length > 0 ? (
              attendance.slice(0, 10).map((att: any, idx: number) => (
                <div key={idx} className="flex justify-between items-center text-sm border-b border-gray-100 pb-2">
                  <span className="text-gray-600">{att.date}</span>
                  <span className={`font-bold px-2 py-0.5 rounded-full text-xs ${att.status === 'Present' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                    {att.status}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-gray-400 text-sm font-medium">No attendance records found.</p>
            )}
          </div>
        </div>

        {/* Marks Card */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
          <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Activity className="text-purple-600" /> Recent Marks
          </h3>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {marks.length > 0 ? (
              marks.slice(0, 10).map((m: any, idx: number) => (
                <div key={idx} className="flex justify-between items-center text-sm border-b border-gray-100 pb-2">
                  <span className="text-gray-600 font-medium">{m.subject}</span>
                  <span className="font-bold text-gray-900">{m.marksObtained} / {m.totalMarks}</span>
                </div>
              ))
            ) : (
              <p className="text-gray-400 text-sm font-medium">No marks records found.</p>
            )}
          </div>
        </div>

        {/* Fees Card */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm md:col-span-2">
          <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Wallet className="text-green-600" /> Fee History
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 border-b text-gray-500">
                <tr>
                  <th className="p-3">Month</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {fees.length > 0 ? (
                  fees.slice(0, 5).map((f: any, idx: number) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="p-3 font-medium text-gray-800">{f.feeMonth || "—"}</td>
                      <td className="p-3 text-gray-900 font-bold">Rs {(Number(f.amount || f.totalAmount || f.financial?.amount || f.amountPaid || 0)).toLocaleString()}</td>
                      <td className="p-3">
                        <span className={`font-bold px-2 py-0.5 rounded-full text-xs ${(f.status || "").toLowerCase() === 'paid' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                          {f.status || ((f.amountPaid && f.amountPaid >= (f.amount || 5000)) ? "Paid" : "Pending")}
                        </span>
                      </td>
                      <td className="p-3 text-gray-500">{formatFeeHistoryDate(f)}</td>
                      <td className="p-3">
                        {/* Row 13 — Collect Fee: this table was read-only;
                            pending rows now offer the same collect flow
                            as the /fees ledger. */}
                        {(f.status || "").toLowerCase() !== "paid" && (
                          <RequirePermission permissions={[PERMISSIONS.fees.create]}>
                            <button
                              onClick={() => setCollectTarget({
                                fee: { ...f, studentId: student.id, feeMonth: f.feeMonth },
                                studentName: student.fullName || student.name,
                                studentClass: student.classGrade,
                                studentSection: student.section,
                                rollNumber: student.rollNumber,
                              })}
                              className="text-green-700 hover:text-green-800 bg-green-50 hover:bg-green-100 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs font-bold"
                              title="Collect fee payment"
                            >
                              <DollarSign size={14} /> Collect
                            </button>
                          </RequirePermission>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-gray-400 font-medium">No fee records found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      <ConfirmDeleteModal
        isOpen={confirmDelete}
        title="Delete Student"
        description="Are you sure you want to delete/archive this student?"
        itemName={student.fullName || student.name}
        isDeleting={deleteMutation.isPending}
        onConfirm={handleDeleteStudent}
        onCancel={() => setConfirmDelete(false)}
      />
      {/* Row 13 — Collect Fee modal (shared with the /fees ledger) */}
      <CollectFeeModal
        target={collectTarget}
        isOpen={!!collectTarget}
        onClose={() => setCollectTarget(null)}
      />
    </div>
  );
}
