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
    } else if (markBeats(mark, recency, existing.record, existing.recency)) {
      winners.set(key, { record: mark, recency, firstIndex: existing.firstIndex });
    }
  });
  return [...winners.values()]
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((entry) => entry.record);
}

/** Audit 31 Dec 2026: a real mark (totalMarks > 0) always beats a 0/0
 * skills placeholder for the same subject+term, however new the
 * placeholder is. saveSkills() creates that placeholder when no mark
 * doc matches its lookup, and the old recency-only winner then showed
 * "0 / 0" in Student 360 while Exams showed the real 88. Mirrors
 * dedupeCanonicalMarks (parent results / transcripts). */
export function isPlaceholderMark(mark: Record<string, any>): boolean {
  return !(Number(mark?.totalMarks ?? mark?.maxMarks ?? 0) > 0);
}
function markBeats(
  candidate: Record<string, any>, candidateRecency: number,
  current: Record<string, any>, currentRecency: number
): boolean {
  const candidateReal = isPlaceholderMark(candidate) ? 0 : 1;
  const currentReal = isPlaceholderMark(current) ? 0 : 1;
  if (candidateReal !== currentReal) return candidateReal > currentReal;
  return candidateRecency > currentRecency;
}

/**
 * N25 rework — collapse mark rows to ONE row per subject (latest mark wins).
 *
 * Why the per-term dedupe above was not enough for Student 360: the 360
 * "Recent Marks" strip shows NO term at all (subject + score only), and the
 * aggregate has no term filter — it renders every marks doc for the student.
 * A student can hold the same scores in more than one term ("1st Term"
 * and "Final Exams" are genuinely different exams, not two spellings of
 * one), so per-term dedupe kept English and Mathematics twice each — four
 * rows the user reads as duplicates. A stronger term normalizer would not
 * fix that either.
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
    } else if (markBeats(mark, recency, existing.record, existing.recency)) {
      winners.set(key, { record: mark, recency, firstIndex: existing.firstIndex });
    }
  });
  return [...winners.values()]
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((entry) => entry.record);
}

/**
 * 10 Dec 2026 re-audit #11 — scope the Student 360 "Recent Marks" strip to
 * ONE term: the same term the Exams/Result ledger defaults to.
 *
 * The strip shows NO term (subject + score only), but the old code fed it
 * every term's marks and let "most recently updated" win per subject. A
 * student can hold a different score per term — e.g. Final Exams
 * English 88 (the ledger) vs an older-term English 85 — and whichever
 * other-term doc was touched last won the strip, so 360 showed 85 while
 * /exams, /result and /transcripts all showed 88. The winner was decided
 * by write recency across terms, which no reader can see or predict.
 *
 * The strip now reads the same term-scoped source as the ledger: "Final
 * Exams" (EXAM_TERMS[0] on /exams and /marks) when the student has any
 * Final Exams marks — legacy term-less docs count as Final Exams, exactly
 * as the ledger treats them — otherwise the term of the most recently
 * updated mark. Within that term, per-subject+term dedupe still applies.
 * The average below is computed from this list, so it agrees with the
 * ledger's default view too. Per-exam detail is untouched — the Marks /
 * Exams pages still filter by term and show every exam separately.
 */
export const LEDGER_DEFAULT_TERM = "Final Exams";

export function select360TermMarks<T extends Record<string, any>>(marks: T[]): T[] {
  if (!Array.isArray(marks)) return [];
  // Audit 31: 0/0 skills placeholders are not marks — never let one
  // scope the strip to its term or render as "0 / 0" beside real marks.
  const rows = marks.filter((m) => m && !isPlaceholderMark(m));
  if (rows.length === 0) return [];
  const termOf = (mark: T): string => normalizeTerm(mark.term || mark.examType);
  const scopedTo = (term: string): T[] =>
    rows.filter((mark) => termOf(mark) === term);
  const finalExams = scopedTo(LEDGER_DEFAULT_TERM);
  if (finalExams.length > 0) {
    return dedupeMarksBySubjectAndTerm(finalExams);
  }
  // No Final Exams marks: fall back to the term of the most recently
  // updated mark (the old recency rule, used only to choose the TERM).
  let latestTerm = termOf(rows[0]);
  let latestRecency = Number.NEGATIVE_INFINITY;
  for (const mark of rows) {
    const recency = Math.max(markTimestamp(mark.updatedAt), markTimestamp(mark.createdAt));
    if (recency > latestRecency) {
      latestRecency = recency;
      latestTerm = termOf(mark);
    }
  }
  return dedupeMarksBySubjectAndTerm(scopedTo(latestTerm));
}

export interface FeeSummary {
  totalRecords: number;
  totalCollected: number;
  totalPending: number;
  grossTotal: number;
}

/**
 * The ONE canonical per-record fee derivation (F2): every displayed total
 * (Dashboard headline + per-class rows, Analytics, Fees page summary, AI
 * tenant snapshot) goes through here via computeFeeSummary.
 *
 * Invariant: pending is ALWAYS derived as assessed − collected (floored
 * at 0). The stored `amountDue` is never trusted: it is a denormalised
 * field that can go stale — the PUT fee endpoint (updateFee,
 * services/fees.service.ts) is a raw merge-update that writes
 * amountPaid/amountDue/status independently with no recomputation
 * (UpdateFeeSchema is CreateFeeSchema.partial()), and reconcile only
 * heals amount <= 0 records, never a stale amountDue. Trusting it let
 * a partial record with a stale full-month amountDue count
 * collected + pending > assessed (e.g. Rs 2,000 paid + Rs 5,000 stale
 * due on a Rs 5,000 fee = Rs 7,000 against Rs 5,000 assessed), and the
 * old `due > 0 ? due : assessed` fallback counted a fully-paid-amount
 * partial record (amountPaid == assessed, due 0) as pending the whole
 * assessment again.
 *
 * The only way collected + pending can still exceed the assessed amount
 * is a genuine overpayment (collected > assessed, e.g. Collect Fee on
 * a stale due): that excess is real cash recorded as collected, not an
 * invented value, so collected is not clamped.
 */
export function resolveFeeRecordAmounts(record: any): { collected: number; pending: number } {
  const status = (record.status || record.financial?.status || "").toString().toLowerCase().trim();
  const isPaid = status === "paid";

  // Resolve collected amount (verified cash)
  const rawPaid = Number(record.amountPaid ?? record.financial?.amountPaid ?? 0);
  const rawAssessed = Number(record.amount ?? record.financial?.amount ?? record.paymentDetails?.amount ?? 0);
  const assessed = rawAssessed > 0 ? rawAssessed : 5000;

  const collected = isPaid ? (rawPaid > 0 ? rawPaid : assessed) : Math.max(0, rawPaid);

  // Pending is derived, never read from the stored amountDue (see above).
  const pending = isPaid ? 0 : Math.max(0, assessed - collected);

  return { collected, pending };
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

  // F2-residual: delegate to resolveFeeRecordAmounts. The derivation
  // lived here as a second copy and drifted with it — one site now.
  for (const r of records) {
    const { collected, pending } = resolveFeeRecordAmounts(r);
    totalCollected += collected;
    totalPending += pending;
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
    const rawCls = String(s.classGrade || s.className || s.classId || "");
    const cls = formatClassLabel(rawCls);
    const compoundSec = rawCls.match(/[-\s]([A-Za-z])\s*$/)?.[1];
    const sec = cleanSectionName(s.section || compoundSec || "A");
    const key = cls ? `${cls} - Section ${sec}` : `Unassigned - Section ${sec}`;
    byClassSection.set(key, (byClassSection.get(key) || 0) + 1);
  }
  return [...byClassSection.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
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
 * that is November 2026 (a Rs 5,000 payment landed on 22 Nov; December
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
 * Records belonging to the given "Month YYYY" label.
 *
 * F2 — ONE canonical month-membership rule for fee records, shared by
 * the Dashboard, the Fees page (listFees) and Analytics. The Dashboard
 * used to match a record by 3-letter prefix only ("dec"), so a
 * December 2025 record counted in December 2026, while Analytics
 * (prefix + year string) excluded it — and a legacy bare month
 * ("November", no year) was counted by the Dashboard and the Fees page
 * but excluded by Analytics. Three total paths, three month rules,
 * three answers for the same month.
 *
 * The rule now: a record belongs to "Month YYYY" when its feeMonth
 * canonicalizes to that label. A bare month canonicalizes with the
 * same default year 2026 that normalizeBillingMonth /
 * resolveLatestBillingMonth / parseFeeMonthLabel already use, so
 * "November" is November 2026 everywhere. A record from another year
 * ("December 2025") never belongs to "December 2026". A record with
 * no parseable month at all is counted in the selected month — the
 * long-standing Dashboard/Analytics convention for month-less rows.
 */
export function feeRecordBelongsToMonth(record: any, monthLabel: string): boolean {
  const target = canonicalFeeMonthLabel(monthLabel);
  if (!target) return false;
  const label = feeRecordMonthLabel(record);
  if (!label) return true;
  return label === target;
}

export function filterFeesByMonth(records: any[], monthLabel: string): any[] {
  if (!canonicalFeeMonthLabel(monthLabel)) return [];
  return (records || []).filter((r) => feeRecordBelongsToMonth(r, monthLabel));
}

/** Canonical "Month YYYY" label for a fee record's stored month, or null when it carries none / an unparseable one. Field order matches FeePersistenceMapper.fromFirestore (feeMonth, then paymentDetails.billingMonth, then financial.feeMonth, then month). */
function feeRecordMonthLabel(record: any): string | null {
  const raw = (record?.feeMonth ?? record?.paymentDetails?.billingMonth ?? record?.financial?.feeMonth ?? record?.month ?? "").toString().trim();
  if (!raw) return null;
  return canonicalFeeMonthLabel(raw);
}

/** The canonical `fee_<studentId>_<monthkey>` doc id for a record, or null when either half is unknown. */
function feeRecordCanonicalDocId(record: any): string | null {
  const studentId = (record?.studentId ?? record?.identity?.studentId ?? "").toString().trim();
  const label = feeRecordMonthLabel(record);
  if (!studentId || !label) return null;
  const parsed = parseFeeMonthLabel(label);
  if (!parsed) return null;
  return `fee_${studentId}_${FEE_MONTH_NAMES[parsed.monthIdx - 1].slice(0, 3).toLowerCase()}${parsed.year}`;
}

function feeRecordIsPaid(record: any): boolean {
  return (record?.status ?? record?.financial?.status ?? "").toString().toLowerCase().trim() === "paid";
}

function feeRecordRecency(record: any): number {
  return Math.max(
    markTimestamp(record?.updatedAt ?? record?.metadata?.updatedAt),
    markTimestamp(record?.createdAt ?? record?.metadata?.createdAt)
  );
}

/**
 * Strict winner order between two records for the same student+month.
 * Paid beats unpaid; the canonical `fee_<student>_<month>` doc beats a
 * legacy duplicate; the most recently updated wins; an exact tie falls
 * to the lowest doc id. A total order, so the winner never depends on
 * the order Firestore happened to return the records in.
 */
function feeRecordBeats(a: any, b: any): boolean {
  const aPaid = feeRecordIsPaid(a);
  const bPaid = feeRecordIsPaid(b);
  if (aPaid !== bPaid) return aPaid;
  const aCanon = feeRecordCanonicalDocId(a);
  const bCanon = feeRecordCanonicalDocId(b);
  const aIsCanon = !!aCanon && String(a?.id ?? "") === aCanon;
  const bIsCanon = !!bCanon && String(b?.id ?? "") === bCanon;
  if (aIsCanon !== bIsCanon) return aIsCanon;
  const aRec = feeRecordRecency(a);
  const bRec = feeRecordRecency(b);
  if (aRec !== bRec) return aRec > bRec;
  return String(a?.id ?? "") < String(b?.id ?? "");
}

/** The single canonical record among records for ONE student+month, or null for an empty input. */
export function pickCanonicalFeeRecord<T extends Record<string, any>>(records: T[]): T | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  let winner = records[0];
  for (let i = 1; i < records.length; i++) {
    if (feeRecordBeats(records[i], winner)) winner = records[i];
  }
  return winner;
}

/**
 * F2 — collapse fee records to ONE per student per billing month.
 *
 * The Dashboard used to sum every raw fee record for the month, so a
 * duplicate row (same student, same month — a legacy re-seed, a stale
 * pending copy of a paid record) inflated the totals by its own
 * amount, while the Fees page (listFees -> reconcileTenantFees)
 * counted one record per student+month. The Dashboard total was
 * therefore a function of unreconciled raw state and moved whenever a
 * Fees/Analytics load reconciled between two Dashboard loads — live:
 * Gross 220,000 vs 220,213 vs 220,911. The same shared rule now
 * picks the survivor in both places (Dashboard aggregation here,
 * reconcile's survivor pick in FeesService), so the totals cannot
 * move when reconcile runs.
 *
 * Grouping is by student + canonical month label ("November" and
 * "November 2026" are the same group). Records with no student id
 * cannot be proven to duplicate another row, so each is kept — the
 * same rule dedupeMarksBySubjectAndTerm uses for subject-less marks.
 * First-seen order is preserved.
 */
export function dedupeFeeRecordsByStudentMonth<T extends Record<string, any>>(records: T[]): T[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const groups = new Map<string, { record: T; firstIndex: number }[]>();
  records.forEach((record, index) => {
    if (!record) return;
    const studentId = (record?.studentId ?? record?.identity?.studentId ?? "").toString().trim();
    const label = feeRecordMonthLabel(record);
    const key = studentId ? `${studentId}|||${label ?? "__no_month__"}` : `__no_student__${index}`;
    const group = groups.get(key);
    if (group) group.push({ record, firstIndex: index });
    else groups.set(key, [{ record, firstIndex: index }]);
  });
  const winners: { record: T; firstIndex: number }[] = [];
  for (const group of groups.values()) {
    const winner = pickCanonicalFeeRecord(group.map((g) => g.record));
    if (winner) winners.push({ record: winner, firstIndex: Math.min(...group.map((g) => g.firstIndex)) });
  }
  return winners.sort((a, b) => a.firstIndex - b.firstIndex).map((w) => w.record);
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

/**
 * Normalise a stored attendance `date` to "YYYY-MM-DD" for trend matching.
 *
 * 12 Dec 2026 audit: dashboard trend showed "No attendance recorded in
 * the last 7 days" while marked days existed inside the window. The
 * matcher used strict string equality, so any record stored as an ISO
 * datetime ("2026-12-07T00:00:00.000Z"), DD-MM-YYYY, or a Firestore
 * Timestamp was silently excluded. Write paths enforce YYYY-MM-DD, but
 * legacy/imported docs pass through the mapper raw — normalise at match
 * time instead of trusting storage. Returns "" when unparseable (the
 * record then simply does not plot; nothing is invented).
 */
export function normalizeAttendanceDate(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  if (typeof value === "object") {
    const v: any = value as any;
    if (typeof v.toDate === "function") {
      const d = v.toDate();
      return d instanceof Date && !isNaN(d.getTime())
        ? d.toISOString().slice(0, 10)
        : "";
    }
    const seconds = v._seconds ?? v.seconds;
    if (typeof seconds === "number") {
      return new Date(seconds * 1000).toISOString().slice(0, 10);
    }
    return "";
  }
  const str = String(value).trim();
  if (!str) return "";
  // YYYY-MM-DD or ISO datetime starting with it.
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // DD-MM-YYYY / DD/MM/YYYY (tenant display format; day-first).
  const dmy = str.match(/^(\d{2})[-\/.](\d{2})[-\/.](\d{4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    }
    return "";
  }
  const parsed = Date.parse(str);
  return isNaN(parsed) ? "" : new Date(parsed).toISOString().slice(0, 10);
}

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

    const dayRecords = (allAttendanceRecords || []).filter(
      (a: any) => normalizeAttendanceDate(a.date) === dateStr
    );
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

/**
 * F4: the ONE rule for "how many staff". Every surface that shows a
 * staff total — Dashboard, Analytics, Staff directory, staffAnalytics,
 * rebuildStats, quota — must count exactly these records, so the pages
 * can never disagree again (live 9 Dec 2026: Dashboard/Analytics showed
 * 10 while the directory showed 9).
 *
 * A record counts iff it is a real, current roster record:
 * - `deleted: true` is out (StaffRepository.bulkDelete marks a removal
 *   this way), and
 * - `deletedAt` set is out: archive() and BaseRepository.softDelete()
 *   mark a removal with deletedAt alone (no `deleted` flag), so a
 *   `!deleted`-only check still counted archived / soft-deleted staff —
 *   the Dashboard even bucketed them as Active (unknown status falls
 *   through to the Active bucket).
 * Status is deliberately NOT part of the rule: terminated / resigned /
 * on-leave members are still staff records (the directory total the
 * 9 Dec verification used includes them). The quota-specific
 * `countNonTerminated` stays separate. Restoring a record clears
 * deletedAt (restore()), so it counts again.
 */
export function isCountedStaffRecord(staff: any): boolean {
  if (!staff) return false;
  return !staff.deleted && !staff.deletedAt;
}

/**
 * Item 6 (11 Dec 2026 live check) — staff-count ambiguity. The
 * directory listed 10 names while billing (9/10 seats) and payroll
 * (9 staff) counted 9: the extra row is the admin account's staff
 * record, which neither billing nor payroll counts. Nothing on the
 * directory said so, so the heading, the list, billing and payroll
 * looked contradictory.
 *
 * The counting rule itself does NOT change (billing keeps counting
 * exactly who it counted): a record counts for a staff seat iff it
 * is a counted roster record and not terminated — the
 * `countNonTerminated` billing rule, which is also payroll's
 * exclusion. What changes is presentation: an admin/super-admin
 * account record that does not count for a seat is labelled
 * "Admin — not counted in staff seats" in the directory and the
 * heading arithmetic shows it separately, instead of silently
 * inflating the visible names over the counted staff.
 */
const ADMIN_ACCOUNT_ROLES = new Set([
  "admin",
  "schooladmin",
  "superadmin",
  "super_admin",
  "super-admin",
]);

export function isAdminAccountStaffRecord(staff: any): boolean {
  if (!staff) return false;
  const candidates = [
    staff.role,
    staff.designation,
    staff.professional?.role,
    staff.professional?.designation,
  ];
  return candidates.some(
    (c) => typeof c === "string" && ADMIN_ACCOUNT_ROLES.has(c.trim().toLowerCase())
  );
}

/** Billing/payroll seat rule: counted roster record, not terminated. */
export function isCountedForStaffSeat(staff: any): boolean {
  if (!isCountedStaffRecord(staff)) return false;
  return String(staff.status || "active").trim().toLowerCase() !== "terminated";
}

/** Admin account row the directory must label as not counted. */
export function isAdminNotCountedInStaffSeats(staff: any): boolean {
  return isAdminAccountStaffRecord(staff) && !isCountedForStaffSeat(staff);
}

