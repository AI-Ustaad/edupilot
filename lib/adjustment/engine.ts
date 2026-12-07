// Adjustment Periods — pure auto-assignment engine (Dec 2026).
// No Firestore, no I/O: given one leave-day's period slots and the candidate
// teachers, it plans who covers what. The service layer loads the data and
// applies the plan (writes assignments + debt ledger).
//
// Rules encoded here (user-confirmed 7 Dec 2026):
// - Debtors first: teachers who owe periods get assigned before teachers
//   who owe nothing, oldest debt first.
// - One period per debtor per day (round 1); the cap lifts to `maxPerDay`
//   (default 4) only when no one-per-day candidate is free — the shortage
//   rule, debtors first again.
// - No clash: a substitute must be free in that day+period slot (no own
//   class) and must not already be assigned to another class in the same
//   period that day.
// - A slot with no eligible teacher is reported uncovered, never force-filled.

export interface AdjustmentSlot {
  date: string;
  day: string;
  period: string;
  classGrade: string;
  section: string;
  subject: string;
}

export interface AdjustmentCandidate {
  teacherId: string;
  teacherName: string;
  /** Periods this teacher still owes (> 0 = debtor). */
  debtRemaining: number;
  /** ISO timestamp of the oldest still-unpaid debt; null when no debt. */
  firstOwedAt: string | null;
  /** "day|period" keys (e.g. "Monday|2") this teacher is free in. */
  freePeriods: Set<string>;
  /** Adjustments already assigned to this teacher on this date. */
  assignedToday: number;
}

export interface PlannedAssignment {
  slot: AdjustmentSlot;
  substituteTeacherId: string;
  substituteTeacherName: string;
  /** True when the substitute is a debtor repaying one period of his debt. */
  repaysDebt: boolean;
}

export interface PlanResult {
  assignments: PlannedAssignment[];
  uncovered: AdjustmentSlot[];
}

export const MAX_ADJUSTMENTS_PER_DAY = 4;

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function normalizeTeacherName(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** Weekday name for a "YYYY-MM-DD" calendar date, or null on weekends / invalid input. */
export function weekdayNameForDate(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "")) return null;
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return null;
  return DAY_NAMES[day];
}

/** Inclusive list of "YYYY-MM-DD" dates in [startDate, endDate]; [] when the range is invalid. */
export function datesInRange(startDate: string, endDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "") || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || "")) return [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
  const out: string[] = [];
  const cur = new Date(start);
  while (cur <= end) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

function candidateOrder(a: AdjustmentCandidate, b: AdjustmentCandidate): number {
  const aDebtor = a.debtRemaining > 0;
  const bDebtor = b.debtRemaining > 0;
  if (aDebtor !== bDebtor) return aDebtor ? -1 : 1;
  if (aDebtor && bDebtor) {
    // Oldest debt first; a missing timestamp sorts after a real one.
    if (a.firstOwedAt && b.firstOwedAt && a.firstOwedAt !== b.firstOwedAt) {
      return a.firstOwedAt < b.firstOwedAt ? -1 : 1;
    }
    if (a.firstOwedAt && !b.firstOwedAt) return -1;
    if (!a.firstOwedAt && b.firstOwedAt) return 1;
    if (b.debtRemaining !== a.debtRemaining) return b.debtRemaining - a.debtRemaining;
  }
  return 0;
}

/**
 * Plan substitutes for one leave-day's slots.
 * `candidates` must already exclude the absent teacher and anyone on leave
 * that day; `freePeriods` must already exclude each teacher's own classes.
 * Slots are processed in period order so the result is deterministic.
 */
export function planAdjustments(
  slots: AdjustmentSlot[],
  candidates: AdjustmentCandidate[],
  opts?: { maxPerDay?: number }
): PlanResult {
  const maxPerDay = opts?.maxPerDay ?? MAX_ADJUSTMENTS_PER_DAY;
  const counts = new Map<string, number>();
  for (const c of candidates) counts.set(c.teacherId, Math.max(0, c.assignedToday || 0));
  // A teacher cannot be in two classrooms in the same period.
  const usedTeacherPeriod = new Set<string>();

  const orderedSlots = [...slots].sort((a, b) => Number(a.period) - Number(b.period));
  const assignments: PlannedAssignment[] = [];
  const uncovered: AdjustmentSlot[] = [];

  for (const slot of orderedSlots) {
    const slotKey = `${slot.day}|${slot.period}`;
    const eligible = (cap: number) =>
      candidates
        .filter((c) => c.freePeriods.has(slotKey))
        .filter((c) => !usedTeacherPeriod.has(`${c.teacherId}|${slot.period}`))
        .filter((c) => (counts.get(c.teacherId) || 0) < cap)
        .sort(candidateOrder);

    // Round 1 — one period per teacher per day.
    let picked = eligible(1)[0];
    // Round 2 — shortage: lift the cap to maxPerDay, debtors first.
    if (!picked && maxPerDay > 1) picked = eligible(maxPerDay)[0];

    if (!picked) {
      uncovered.push(slot);
      continue;
    }
    counts.set(picked.teacherId, (counts.get(picked.teacherId) || 0) + 1);
    usedTeacherPeriod.add(`${picked.teacherId}|${slot.period}`);
    assignments.push({
      slot,
      substituteTeacherId: picked.teacherId,
      substituteTeacherName: picked.teacherName,
      repaysDebt: picked.debtRemaining > 0,
    });
  }

  return { assignments, uncovered };
}
