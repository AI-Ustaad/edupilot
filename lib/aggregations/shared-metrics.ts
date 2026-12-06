/**
 * lib/aggregations/shared-metrics.ts
 *
 * Single Source of Truth for shared financial and attendance metrics.
 * Ensures /dashboard, /fees, /attendance, and /result agree 100%.
 */

import { normalizeTerm, canonicalizeSubject, formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";

/**
 * N25 — collapse duplicate mark rows to one row per subject per exam.
 *
 * The marks collection can hold the same logical mark under more than one doc
 * id: saveSkills() creates a fresh random-id doc whenever no existing mark
 * matches, and normalizeTerm() passes unrecognised term spellings through
 * verbatim, so the same exam saved under two spellings lands in two
 * deterministic doc ids. Term-filtered lists (Marks/Exams pages) never show
 * this because they filter strictly by one normalized term.
 *
 * Key: normalized term + canonical subject. When several rows share a key the
 * most recently updated one wins (updatedAt, then createdAt); ties keep the
 * first-seen row. Rows without a subject cannot be proven to duplicate another
 * row, so each is kept. First-seen order is preserved.
 */
function markTimestamp(value: unknown): number {
  if (value == null) return Number.NEGATIVE_INFINITY;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
  }
  if (typeof value === "object") {
    const obj = value as any;
    if (typeof obj.toDate === "function") {
      try {
        return obj.toDate().getTime();
      } catch {
        return Number.NEGATIVE_INFINITY;
      }
    }
    if (typeof obj._seconds === "number") return obj._seconds * 1000;
  }
  return Number.NEGATIVE_INFINITY;
}

export function dedupeMarksBySubjectAndTerm<T extends Record<string, any>>(marks: T[]): T[] {
  if (!Array.isArray(marks)) return [];
  const winners = new Map<string, { record: T; recency: number; firstIndex: number }>();
  marks.forEach((mark, index) => {
    if (!mark) return;
    const subject = canonicalizeSubject(mark.subject).toLowerCase();
    const key = subject
      ? `${normalizeTerm(mark.term || mark.examType)}|||${subject}`
      : `__unidentified__${index}`;
    const recency = Math.max(markTimestamp(mark.updatedAt), markTimestamp(mark.createdAt));
    const existing = winners.get(key);
    if (!existing) {
      winners.set(key, { record: mark, recency, firstIndex: index });
    } else if (recency > existing.recency) {
      winners.set(key, { record: mark, recency, firstIndex: existing.firstIndex });
    }
  });
  return [...winners.values()]
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((entry) => entry.record);
}

/**
 * N25 rework — collapse mark rows to ONE row per subject (latest mark wins).
 *
 * Why the per-term dedupe above was not enough for Student 360: the 360
 * "Recent Marks" strip shows NO term at all (subject + score only), and the
 * aggregate has no term filter — it renders every marks doc for the student.
 * Ahmed Shah holds the same scores in more than one term ("1st Term" from the
 * Class 1-A reconciliation seed, "Final Exams" from the Exams/Marks ledger,
 * whose term dropdown defaults to "Final Exams"), so per-term dedupe kept
 * English 88 and Mathematics 92 twice each — four rows the user reads as
 * duplicates. A stronger term normalizer would not fix that either: the two
 * terms are genuinely different exams, not two spellings of one.
 *
 * So the 360 strip dedupes by canonical subject only: the most recently
 * updated mark per subject wins (updatedAt, then createdAt); ties keep the
 * first-seen row. Rows without a subject cannot be proven to duplicate
 * another row, so each is kept. First-seen order is preserved. Per-exam
 * detail is untouched — the Marks/Exams pages still filter by term and show
 * every exam separately.
 */
export function dedupeMarksBySubject<T extends Record<string, any>>(marks: T[]): T[] {
  if (!Array.isArray(marks)) return [];
  const winners = new Map<string, { record: T; recency: number; firstIndex: number }>();
  marks.forEach((mark, index) => {
    if (!mark) return;
    const subject = canonicalizeSubject(mark.subject).toLowerCase();
    const key = subject ? subject : `__unidentified__${index}`;
    const recency = Math.max(markTimestamp(mark.updatedAt), markTimestamp(mark.createdAt));
    const existing = winners.get(key);
    if (!existing) {
      winners.set(key, { record: mark, recency, firstIndex: index });
    } else if (recency > existing.recency) {
      winners.set(key, { record: mark, recency, firstIndex: existing.firstIndex });
    }
  });
  return [...winners.values()]
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((entry) => entry.record);
}

export interface FeeSummary {
  totalRecords: number;
  totalCollected: number;
  totalPending: number;
  grossTotal: number;
}

/**
 * Computes exact financial conservation invariants for a set of fee records.
 * Collected + Pending === Gross
 */
export function resolveFeeRecordAmounts(record: any): { collected: number; pending: number } {
  const status = (record.status || record.financial?.status || "").toString().toLowerCase().trim();
  const isPaid = status === "paid";

  // Resolve collected amount (verified cash)
  const rawPaid = Number(record.amountPaid ?? record.financial?.amountPaid ?? 0);
  const rawAssessed = Number(record.amount ?? record.financial?.amount ?? record.paymentDetails?.amount ?? 0);
  const assessed = rawAssessed > 0 ? rawAssessed : 5000;

  const collected = isPaid ? (rawPaid > 0 ? rawPaid : assessed) : Math.max(0, rawPaid);

  // Resolve pending amount
  const rawDue = Number(record.amountDue ?? record.financial?.amountDue ?? 0);
  const due = isPaid ? 0 : (rawDue > 0 ? rawDue : Math.max(0, assessed - collected));

  return {
    collected,
    pending: isPaid ? 0 : (due > 0 ? due : assessed),
  };
}

export function computeFeeSummary(records: any[]): FeeSummary {
  if (!Array.isArray(records) || records.length === 0) {
    return {
      totalRecords: 0,
      totalCollected: 0,
      totalPending: 0,
      grossTotal: 0,
    };
  }

  let totalCollected = 0;
  let totalPending = 0;

  for (const r of records) {
    const status = (r.status || r.financial?.status || "").toString().toLowerCase().trim();
    const isPaid = status === "paid";
    
    // Resolve collected amount (verified cash)
    const rawPaid = Number(r.amountPaid ?? r.financial?.amountPaid ?? 0);
    const rawAssessed = Number(r.amount ?? r.financial?.amount ?? r.paymentDetails?.amount ?? 0);
    const assessed = rawAssessed > 0 ? rawAssessed : 5000;

    const collected = isPaid ? (rawPaid > 0 ? rawPaid : assessed) : Math.max(0, rawPaid);

    // Resolve pending amount
    const rawDue = Number(r.amountDue ?? r.financial?.amountDue ?? 0);
    const due = isPaid ? 0 : (rawDue > 0 ? rawDue : Math.max(0, assessed - collected));

    totalCollected += collected;
    totalPending += (isPaid ? 0 : (due > 0 ? due : assessed));
  }

  return {
    totalRecords: records.length,
    totalCollected,
    totalPending,
    grossTotal: totalCollected + totalPending,
  };
}

export interface ClassDistributionEntry {
  name: string;
  value: number;
}
export function computeClassDistribution(students: any[]): ClassDistributionEntry[] {
  const byClassSection = new Map<string, number>();
  for (const s of students || []) {
    if (!s) continue;
    const cls = formatClassLabel(s.classGrade || s.className || s.classId || "");
    const sec = cleanSectionName(s.section || "A");
    const key = cls ? `${cls} - Section ${sec}` : `Unassigned - Section ${sec}`;
    byClassSection.set(key, (byClassSection.get(key) || 0) + 1);
  }
  return [...byClassSection.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export interface DailyCollectedPoint {
  /** "MM-DD" label, matching the chart's existing date format. */
  date: string;
  /** Full "YYYY-MM-DD" date (Asia/Karachi), for sorting and tests. */
  fullDate: string;
  /** Amount actually collected on that date (Rs). */
  revenue: number;
}

/**
 * B28 — group fee collections by the date the money was actually collected.
 *
 * The Analytics "Revenue & Enrollment Trend" used to repeat the CURRENT total
 * collected on every bar (three Rs 10,000 bars for Rs 10,000 total collected
 * across 11-22, 11-24 and 11-26). Bars must show the amount collected ON each
 * date, so the bars sum to the Collected total and every bar's date is a real
 * payment date.
 *
 * Rules: only records with amountPaid > 0 count; the date comes from paidAt
 * (falling back to createdAt for paid records that predate paidAt); unpaid,
 * zero-amount, null and undated records are skipped; same-day payments merge
 * into one point; points sort ascending by date. Dates are Asia/Karachi
 * calendar dates (PKT, UTC+5, no DST), matching the audit's dates.
 */
export function computeDailyCollected(fees: any[]): DailyCollectedPoint[] {
  if (!Array.isArray(fees) || fees.length === 0) return [];
  const byDate = new Map<string, number>();
  for (const f of fees) {
    if (!f) continue;
    const paid = Number(f.amountPaid ?? f.financial?.amountPaid ?? 0);
    if (!Number.isFinite(paid) || paid <= 0) continue;
    const rawDate = f.paidAt ?? f.financial?.paidAt ?? f.paymentDetails?.paidAt ?? f.createdAt;
    const millis = markTimestamp(rawDate);
    if (!Number.isFinite(millis)) continue;
    // Asia/Karachi is UTC+5 with no DST: shift before taking the UTC date.
    const fullDate = new Date(millis + 5 * 3600 * 1000).toISOString().slice(0, 10);
    byDate.set(fullDate, (byDate.get(fullDate) || 0) + paid);
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([fullDate, revenue]) => ({ date: fullDate.slice(5), fullDate, revenue }));
}

/**
 * B28 follow-up — month-scoped Analytics figures.
 *
 * The Analytics headline used to be the Dashboard's latest-billing-month
 * collected (December 2026 → Rs 0) while the trend spanned ALL payments
 * (one bar, 11-22 = Rs 5,000) — so the bars never summed to the headline
 * and the page showed no labelled Collected / Pending / Records figure
 * at all. The Analytics figures now scope to ONE fee month, and the
 * trend scopes to the same month's records, so bars sum to Collected
 * by construction.
 *
 * Default month rule: the latest month with any collection (money
 * actually moved), else the latest month with records. On live data
 * that is November 2026 (Ahmed Shah paid Rs 5,000 on 22 Nov; December
 * is all pending), so the page opens on the month with the payment —
 * and flips to December the day a December payment lands.
 */

const FEE_MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const FEE_MONTH_INDEX: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

function parseFeeMonthLabel(label: string): { monthIdx: number; year: string; order: number } | null {
  const parts = (label || "").trim().split(/\s+/);
  const monthIdx = FEE_MONTH_INDEX[(parts[0] || "").toLowerCase()];
  if (!monthIdx) return null;
  const yearPart = parts[1] || "";
  const year = /^\d{4}$/.test(yearPart) ? yearPart : "2026";
  return { monthIdx, year, order: Number(year) * 12 + monthIdx };
}

/** Canonical "Month YYYY" label for a feeMonth value, or null when it cannot be parsed. */
export function canonicalFeeMonthLabel(value: unknown): string | null {
  const parsed = parseFeeMonthLabel((value ?? "").toString().trim());
  if (!parsed) return null;
  return `${FEE_MONTH_NAMES[parsed.monthIdx - 1]} ${parsed.year}`;
}

/** Distinct feeMonth labels present in the records, newest first. Unparseable months are dropped. */
export function listFeeMonths(records: any[]): string[] {
  const byLabel = new Map<string, number>();
  for (const r of records || []) {
    const label = canonicalFeeMonthLabel(r?.feeMonth ?? r?.financial?.feeMonth ?? r?.month ?? "");
    if (!label) continue;
    const order = parseFeeMonthLabel(label)!.order;
    if (!byLabel.has(label)) byLabel.set(label, order);
  }
  return [...byLabel.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label]) => label);
}

/**
 * The Analytics default month: the latest month with any collection
 * (a record whose resolved collected amount is > 0), else the latest
 * month with records, else null.
 */
export function resolveAnalyticsFeeMonth(records: any[]): string | null {
  const months = listFeeMonths(records || []);
  if (months.length === 0) return null;
  for (const label of months) {
    const monthRecords = filterFeesByMonth(records, label);
    if (monthRecords.some((r) => resolveFeeRecordAmounts(r).collected > 0)) return label;
  }
  return months[0];
}

/**
 * Records belonging to the given "Month YYYY" label. Matches the
 * Dashboard / Fees page convention: the record's feeMonth must carry
 * the month's 3-letter prefix and (when the label has one) its year;
 * a record with no feeMonth at all is counted in the selected month,
 * exactly as the Dashboard does.
 */
export function filterFeesByMonth(records: any[], monthLabel: string): any[] {
  const parsed = parseFeeMonthLabel(monthLabel);
  if (!parsed) return [];
  const prefix = FEE_MONTH_NAMES[parsed.monthIdx - 1].slice(0, 3).toLowerCase();
  return (records || []).filter((r) => {
    const raw = (r?.feeMonth ?? r?.financial?.feeMonth ?? r?.month ?? "").toString().trim();
    if (!raw) return true;
    const lower = raw.toLowerCase();
    return lower.includes(prefix) && lower.includes(parsed.year);
  });
}

export interface MarkedDayTrendPoint {
  date: string;
  day: string;
  label: string;
  percentage: number;
  percent: number;
  present: number;
  absent: number;
  late: number;
  totalMarked: number;
  marked: boolean;
  isMarked: boolean;
}

export interface CalendarDaySlot {
  date: string;
  day: string;
  label: string;
  percentage: number | null;
  percent: number | null;
  present: number;
  absent: number;
  late: number;
  totalMarked: number;
  marked: boolean;
  isMarked: boolean;
}

export interface AttendanceTrendResult {
  markedTrendSeries: MarkedDayTrendPoint[];
  calendarSlots: CalendarDaySlot[];
  attendanceStats: {
    avg: number;
    highest: number;
    lowest: number;
    markedDaysCount: number;
  };
}

/**
 * Computes weekly attendance trend following Option A (Honest Semantics):
 * - Unmarked days (totalMarked === 0) are "no data", NEVER 0% attendance.
 * - markedTrendSeries contains ONLY days where attendance was actually marked (totalMarked > 0).
 * - average, highest, lowest, and markedDaysCount are computed DIRECTLY from markedTrendSeries.
 */
export function computeAttendanceTrend(
  allAttendanceRecords: any[],
  endDateStr?: string,
  totalStudents?: number
): AttendanceTrendResult {
  const endDate = endDateStr ? new Date(endDateStr) : new Date();
  const calendarSlots: CalendarDaySlot[] = [];
  const markedTrendSeries: MarkedDayTrendPoint[] = [];
  const enrolled = Number(totalStudents) || 0;
  const useEnrolledDenominator = enrolled > 0;

  for (let i = 6; i >= 0; i--) {
    const d = new Date(endDate);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);
    const dayLabel = dateStr.slice(5); // "MM-DD"

    const dayRecords = (allAttendanceRecords || []).filter((a: any) => a.date === dateStr);
    const totalMarked = dayRecords.length;
    const isMarked = totalMarked > 0;

    let present = 0;
    let late = 0;
    let absent = 0;

    if (isMarked) {
      for (const rec of dayRecords) {
        const s = String(rec.status || "").toLowerCase().trim();
        if (s === "present") present++;
        else if (s === "late") late++;
        else if (s === "absent") absent++;
        else present++;
      }
    }

    const pct = isMarked
      ? useEnrolledDenominator
        ? Math.round(((present + late) / enrolled) * 100)
        : Math.round(((present + late) / totalMarked) * 100)
      : null;

    const slot: CalendarDaySlot = {
      date: dateStr,
      day: dayLabel,
      label: dayLabel,
      percentage: pct,
      percent: pct,
      present,
      absent,
      late,
      totalMarked,
      marked: isMarked,
      isMarked,
    };

    calendarSlots.push(slot);

    if (isMarked && pct !== null) {
      markedTrendSeries.push({
        date: dateStr,
        day: dayLabel,
        label: dayLabel,
        percentage: pct,
        percent: pct,
        present,
        absent,
        late,
        totalMarked,
        marked: true,
        isMarked: true,
      });
    }
  }

  let avg = 0;
  let highest = 0;
  let lowest = 0;

  if (markedTrendSeries.length > 0) {
    const percentages = markedTrendSeries.map((m) => m.percentage);
    const sum = percentages.reduce((acc, p) => acc + p, 0);
    avg = Math.round(sum / percentages.length);
    highest = Math.max(...percentages);
    lowest = Math.min(...percentages);
  }

  return {
    markedTrendSeries,
    calendarSlots,
    attendanceStats: {
      avg,
      highest,
      lowest,
      markedDaysCount: markedTrendSeries.length,
    },
  };
}

/**
 * N17 — "Today Attendance" percentage.
 *
 * The dashboard KPI must be computed over ALL enrolled students
 * (marked present + late) / total students — never over marked pupils only.
 * Unmarked pupils count in the denominator: with 15P / 0A / 0L / 35U out of
 * 50 enrolled students the result is 30%, never 100%. Late counts as
 * attended, matching the dashboard's existing present+late semantics.
 * Zero enrolled students (or no marks at all) yields 0%, never NaN.
 */
export function computeTodayAttendancePercent(
  present: number,
  late: number,
  totalStudents: number
): number {
  const total = Number(totalStudents) || 0;
  if (total <= 0) return 0;
  const attended = (Number(present) || 0) + (Number(late) || 0);
  return Math.round((attended / total) * 100);
}

/**
 * N22 — Single Source of Truth for staff department resolution.
 *
 * Two pages counted departments with different rules, so they disagreed on
 * the same staff: the Dashboard resolved
 * `st.department || st.professional?.department || "General"` while the
 * Departments page (via `StaffRepository.staffAnalytics`) counted only the
 * raw top-level `s.department` and fell back to `"Unassigned"`. A staff
 * record with no top-level department (department only under
 * `professional.department`, or no department at all) therefore counted as
 * "General" on the Dashboard but "Unassigned" on the Departments page —
 * the audit's "General 9 vs General 8" after the same staff deletion.
 *
 * Every department count in the app must go through `resolveStaffDepartment`
 * (and `countStaffByDepartment` for a whole list). The "General" fallback
 * matches the Dashboard's original rule and the
 * `StaffPersistenceMapper.fromFirestore` default.
 */
export function resolveStaffDepartment(staff: any): string {
  // `||` (not `??`) so an empty-string top-level department still falls
  // through to professional.department, exactly as the Dashboard did.
  const raw = staff?.department || staff?.professional?.department || "";
  const dept = String(raw).trim();
  return dept || "General";
}

/**
 * Counts staff per department using the single N22 resolution rule, so the
 * Dashboard and the Departments page can never disagree again.
 */
export function countStaffByDepartment(staffList: any[]): Record<string, number> {
  const byDepartment: Record<string, number> = {};
  for (const st of staffList || []) {
    const dept = resolveStaffDepartment(st);
    byDepartment[dept] = (byDepartment[dept] || 0) + 1;
  }
  return byDepartment;
}

