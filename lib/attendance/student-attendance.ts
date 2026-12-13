// lib/attendance/student-attendance.ts
// Canonical student attendance percentage — SINGLE SOURCE for Student
// 360, parent dashboard, and parent attendance page.
//
// 13 Dec 2026 parent audit: dashboard showed Attendance 66.7% while
// the attendance page showed 100% (5/5) for the same child. The two
// surfaces computed differently: dashboard API fetched a truncated
// findByStudentIds(limit=30) window with no canonical summary, the
// attendance page fetched all records and computed present-only/total
// inline (Late excluded). Both now use this helper over the full
// record set, with the denominator labelled in the UI.
//
// Definition:
//   attended   = records with status "Present" or "Late"
//                (case-insensitive)
//   marked     = distinct marked dates (duplicate legacy records for
//                the same student-date count once; records with no
//                parseable date count individually)
//   percentage = round(attended / marked * 100)
// No marked days -> percentage is null (honest empty state), never
// an invented 0% or 100%.
// `present` keeps its existing meaning (Present + Late, i.e. attended)
// so existing consumers/tests do not change; `late` is the Late subset.
import { normalizeAttendanceDate } from "@/lib/aggregations/shared-metrics";

export type AttendanceRecordLike =
  | { status?: string; date?: unknown }
  | null
  | undefined;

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
  // One record per student-date is the write invariant
  // (docId `${studentId}_${date}`); legacy duplicates for the same
  // date must not inflate the denominator. Last record for a date
  // wins. Undated records cannot be deduped, so each counts.
  const byDate = new Map<string, AttendanceRecordLike>();
  const undated: AttendanceRecordLike[] = [];
  for (const r of rows) {
    const date = normalizeAttendanceDate((r as any)?.date);
    if (date) byDate.set(date, r);
    else undated.push(r);
  }
  const deduped = [...byDate.values(), ...undated];
  const status = (r: AttendanceRecordLike) =>
    String((r as any)?.status || "").trim().toLowerCase();
  const present = deduped.filter(
    (r) => status(r) === "present" || status(r) === "late"
  ).length;
  const absent = deduped.filter((r) => status(r) === "absent").length;
  const late = deduped.filter((r) => status(r) === "late").length;
  const marked = deduped.length;
  return {
    present,
    absent,
    late,
    marked,
    percentage: marked > 0 ? Math.round((present / marked) * 100) : null,
  };
}

/** Honest labelled percentage, e.g. "100% (5/5 marked days)". */
export function attendancePercentLabel(
  stats: StudentAttendanceStats
): string {
  if (stats.percentage === null || stats.marked === 0) {
    return "— (no marked days)";
  }
  return `${stats.percentage}% (${stats.present}/${stats.marked} marked days)`;
}
