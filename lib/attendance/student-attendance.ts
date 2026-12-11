// lib/attendance/student-attendance.ts
// Item 5 (live check): Student 360 showed Recent Attendance records but
// no attendance percentage. The percentage WAS computed in
// StudentService.student360, but the profile page only extracted
// attendance.records and never rendered attendance.percentage — and the
// service defaulted to an invented 100% when a student had no records.
//
// Definition (the existing one in StudentService, unchanged):
//   attended   = records with status "Present" or "Late"
//   marked     = all attendance records for the student
//   percentage = round(attended / marked * 100)
// No records -> percentage is null (honest empty state), never 100%.
// `present` keeps its existing meaning (Present + Late, i.e. attended)
// so existing consumers/tests do not change; `late` is the Late subset.

export type AttendanceRecordLike = { status?: string } | null | undefined;

export type StudentAttendanceStats = {
  present: number;
  absent: number;
  late: number;
  marked: number;
  percentage: number | null;
};

export function computeStudentAttendanceStats(
  records: AttendanceRecordLike[] | undefined | null
): StudentAttendanceStats {
  const rows = Array.isArray(records) ? records.filter(Boolean) : [];
  const present = rows.filter(
    (r) => r!.status === "Present" || r!.status === "Late"
  ).length;
  const absent = rows.filter((r) => r!.status === "Absent").length;
  const late = rows.filter((r) => r!.status === "Late").length;
  const marked = rows.length;
  return {
    present,
    absent,
    late,
    marked,
    percentage: marked > 0 ? Math.round((present / marked) * 100) : null,
  };
}
