// Adjustment Periods — types for the auto-assignment engine (Dec 2026).
//
// User-confirmed rules (7 Dec 2026):
// 1. LEAVE DAY: an approved leave's periods are auto-assigned to substitutes;
//    the absent teacher accrues a DEBT = number of periods covered for him.
// 2. REPAYMENT: a returning teacher (debtor) is auto-assigned ONE period per
//    day of another teacher who takes leave after him — only in his own free
//    period that day — until his debt is zero. Repayment only happens on days
//    when someone else is absent; otherwise the debt waits.
// 3. SHORTAGE: if available teachers are few and periods to cover are many,
//    a teacher may be assigned 2, 3 or 4 periods in a day (debtors first).
// 4. UNIVERSAL: the same rule applies to all teachers and all leaves.
// 5. AUTOMATED: assignment happens automatically when a leave is approved.

export type AdjustmentStatus = "scheduled" | "uncovered" | "cancelled";

export interface AdjustmentAssignment {
  tenantId: string;
  /** Calendar date of the covered period, YYYY-MM-DD. */
  date: string;
  /** Weekday name, Monday..Friday (timetable days). */
  day: string;
  /** Period number as stored on the timetable, "1".."8". */
  period: string;
  classGrade: string;
  section: string;
  subject: string;
  absentTeacherId: string;
  absentTeacherName: string;
  /** Empty when status is "uncovered". */
  substituteTeacherId: string;
  substituteTeacherName: string;
  /** The leave whose periods this assignment covers. */
  leaveId: string;
  /** True when the substitute is a debtor repaying one period of his debt. */
  repaysDebt: boolean;
  status: AdjustmentStatus;
  createdAt?: Date | string;
}

export interface AdjustmentDebt {
  tenantId: string;
  teacherId: string;
  teacherName: string;
  /** Periods covered for this teacher while on leave (all time). */
  owed: number;
  /** Periods this teacher has repaid by covering for other absent teachers. */
  repaid: number;
  /** owed - repaid: periods still to repay. */
  remaining: number;
  /** ISO timestamp of the oldest still-unpaid debt, null when remaining is 0. */
  firstOwedAt?: string | null;
  lastUpdated?: Date | string;
}

export interface AdjustmentRunSummary {
  leaveId: string;
  /** Period slots that got a substitute. */
  assigned: number;
  /** Period slots with no free teacher available. */
  uncovered: Array<{
    date: string;
    day: string;
    period: string;
    classGrade: string;
    section: string;
    subject: string;
  }>;
  /** Periods newly added to the absent teacher's debt by this run. */
  debtAccrued: number;
  /** Periods repaid by debtor substitutes in this run. */
  debtRepaid: number;
  error?: string;
  /** The date the caller asked to refresh, YYYY-MM-DD (when provided). */
  date?: string;
  /** Fresh assignments for `date`, read after the run — so the caller can
   *  show them immediately instead of waiting for a background refetch. */
  assignments?: (AdjustmentAssignment & { id: string })[];
  /** Fresh debt ledger, read after the run. */
  debts?: (AdjustmentDebt & { id: string })[];
}
