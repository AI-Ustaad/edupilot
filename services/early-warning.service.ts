// services/early-warning.service.ts
// Early-warning analytics (Top 10 #10): flag at-risk students from data the
// school already has — attendance, unpaid fees, and marks movement. NO AI
// quota is used anywhere here: every flag is plain arithmetic over the
// tenant's own records, so this runs free on every tenant, every day.
//
// Boundary rules (non-negotiable — a student exactly ON a threshold is NOT
// at risk, because the threshold is the last safe value, not the first
// dangerous one):
// - Attendance: rate strictly BELOW the threshold flags. Rate exactly equal
//   to the threshold does NOT flag.
// - Fee: a fee due TODAY does NOT flag — only a due date strictly BEFORE
//   today (i.e. genuinely overdue). Zero outstanding never flags.
// - Marks drop: a drop exactly equal to the threshold does NOT flag — only
//   a strictly larger drop. A student missing either term's marks is NOT
//   flagged (no data is not a drop).
// - A student with no data at all (no marked attendance days, no fee
//   records, no marks) is never flagged.

import { StudentRepository } from "@/repositories/student.repository";
import { AttendanceRepository } from "@/repositories/attendance.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { MarksRepository } from "@/repositories/marks.repository";
import { logger } from "@/lib/logger/logger";

export type EarlyWarningReason = "low-attendance" | "fee-overdue" | "marks-drop";

export interface EarlyWarningThresholds {
  /** Attendance % strictly below this flags (default 75). */
  attendanceBelow: number;
  /** Minimum marked days before an attendance rate is trusted (default 5). */
  minMarkedDays: number;
  /** Marks-drop in percentage points strictly above this flags (default 15). */
  marksDropPct: number;
  /** Attendance window in days back from today (default 30). */
  windowDays: number;
}

export const DEFAULT_EARLY_WARNING_THRESHOLDS: EarlyWarningThresholds = {
  attendanceBelow: 75,
  minMarkedDays: 5,
  marksDropPct: 15,
  windowDays: 30,
};

export interface EarlyWarningFlag {
  studentId: string;
  studentName: string;
  classGrade: string;
  reasons: EarlyWarningReason[];
  attendanceRate: number | null;
  markedDays: number;
  overdueFees: number;
  overdueAmount: number;
  currentTermAvg: number | null;
  previousTermAvg: number | null;
  marksDrop: number | null;
}

export interface EarlyWarningInput {
  students: any[];
  attendance: any[];
  fees: any[];
  marks: any[];
  /** Current term label, e.g. "Final Term". Required for the marks-drop check. */
  currentTerm?: string | null;
  previousTerm?: string | null;
  /** "today" as YYYY-MM-DD. Defaults to the Karachi calendar date. */
  today?: string;
  thresholds?: Partial<EarlyWarningThresholds>;
}

export function getKarachiDateString(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);
}

function toDayString(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return "";
}

/** Outstanding balance on a fee record, same arithmetic as the fee-reminder (DEF-012). */
export function feeOutstanding(fee: any): number {
  const totalAmount = Number(fee?.totalAmount ?? fee?.amount ?? fee?.amountDue ?? fee?.amountPaid ?? 0);
  const paidAmount =
    fee?.status === "unpaid" || fee?.status === "pending" || fee?.status === "overdue"
      ? Number(fee?.paidAmount ?? 0)
      : Number(fee?.amountPaid ?? 0);
  const discount = Number(fee?.discount ?? 0);
  return Math.max(0, totalAmount - paidAmount - discount);
}

function isPresent(status: string): boolean {
  const s = (status || "").trim().toLowerCase();
  return s === "present" || s === "late" || s === "halfday" || s === "half-day";
}

function isAbsent(status: string): boolean {
  return (status || "").trim().toLowerCase() === "absent";
}

/** Pure computation — every boundary rule lives here and is unit-tested. */
export function computeEarlyWarnings(input: EarlyWarningInput): EarlyWarningFlag[] {
  const thresholds: EarlyWarningThresholds = {
    ...DEFAULT_EARLY_WARNING_THRESHOLDS,
    ...(input.thresholds ?? {}),
  };
  const today = input.today ?? getKarachiDateString();
  const windowStart = new Date(`${today}T00:00:00Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - thresholds.windowDays);
  const windowStartStr = windowStart.toISOString().slice(0, 10);

  const attendanceByStudent = new Map<string, { present: number; absent: number }>();
  for (const rec of input.attendance ?? []) {
    const date = toDayString(rec?.date);
    if (!date || date < windowStartStr || date > today) continue;
    const sid = String(rec?.studentId ?? "");
    if (!sid) continue;
    const entry = attendanceByStudent.get(sid) ?? { present: 0, absent: 0 };
    if (isPresent(rec?.status)) entry.present++;
    else if (isAbsent(rec?.status)) entry.absent++;
    // Leave / Holiday / anything else is not a marked instructional day.
    attendanceByStudent.set(sid, entry);
  }

  const feesByStudent = new Map<string, { count: number; amount: number }>();
  for (const fee of input.fees ?? []) {
    const sid = String(fee?.studentId ?? "");
    if (!sid) continue;
    const status = String(fee?.status ?? "").trim().toLowerCase();
    if (status === "paid") continue;
    const outstanding = feeOutstanding(fee);
    if (outstanding <= 0) continue;
    // Due today is NOT overdue — only a due date strictly before today.
    const dueDate = toDayString(fee?.dueDate);
    if (dueDate && dueDate < today) { /* overdue by due date */ }
    else {
      // No due date stored: a fee for a past month is overdue; current/future month is not.
      const fm = String(fee?.feeMonth || fee?.month || "");
      const months: Record<string,string> = {january:"01",february:"02",march:"03",april:"04",may:"05",june:"06",july:"07",august:"08",september:"09",october:"10",november:"11",december:"12"};
      const mm = fm.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})/i);
      const iso = fm.match(/(\d{4})-(\d{2})/);
      const feeYm = mm ? `${mm[2]}-${months[mm[1].toLowerCase()]}` : iso ? `${iso[1]}-${iso[2]}` : "";
      if (dueDate && dueDate < today) { /* keep */ } else if (!feeYm || feeYm >= today.slice(0,7)) continue;
    }
    const entry = feesByStudent.get(sid) ?? { count: 0, amount: 0 };
    entry.count++;
    entry.amount += outstanding;
    feesByStudent.set(sid, entry);
  }

  // Marks: average % per student per term (only terms with a positive total).
  const marksByStudentTerm = new Map<string, Map<string, { obtained: number; total: number }>>();
  for (const mark of input.marks ?? []) {
    const sid = String(mark?.studentId ?? "");
    const term = String(mark?.term ?? mark?.examType ?? "").trim();
    const total = Number(mark?.totalMarks ?? 0);
    const obtained = Number(mark?.marksObtained ?? 0);
    if (!sid || !term || total <= 0) continue;
    const terms = marksByStudentTerm.get(sid) ?? new Map();
    const entry = terms.get(term) ?? { obtained: 0, total: 0 };
    entry.obtained += obtained;
    entry.total += total;
    terms.set(term, entry);
    marksByStudentTerm.set(sid, terms);
  }
  const termAvg = (sid: string, term: string | null | undefined): number | null => {
    if (!term) return null;
    const entry = marksByStudentTerm.get(sid)?.get(term);
    if (!entry || entry.total <= 0) return null;
    return (entry.obtained / entry.total) * 100;
  };

  const flags: EarlyWarningFlag[] = [];
  for (const student of input.students ?? []) {
    const studentId = String(student?.id ?? student?.studentId ?? "");
    if (!studentId) continue;
    const reasons: EarlyWarningReason[] = [];

    const att = attendanceByStudent.get(studentId);
    const markedDays = (att?.present ?? 0) + (att?.absent ?? 0);
    let attendanceRate: number | null = null;
    if (att && markedDays >= thresholds.minMarkedDays) {
      attendanceRate = (att.present / markedDays) * 100;
      // Strictly below: exactly at the threshold is NOT flagged.
      if (attendanceRate < thresholds.attendanceBelow) reasons.push("low-attendance");
    }

    const feeInfo = feesByStudent.get(studentId);
    const overdueFees = feeInfo?.count ?? 0;
    const overdueAmount = feeInfo?.amount ?? 0;
    if (overdueFees > 0) reasons.push("fee-overdue");

    const currentTermAvg = termAvg(studentId, input.currentTerm);
    const previousTermAvg = termAvg(studentId, input.previousTerm);
    let marksDrop: number | null = null;
    if (currentTermAvg !== null && previousTermAvg !== null) {
      marksDrop = previousTermAvg - currentTermAvg;
      // Strictly above: a drop exactly equal to the threshold is NOT flagged.
      if (marksDrop > thresholds.marksDropPct) reasons.push("marks-drop");
    }

    if (reasons.length === 0) continue;
    flags.push({
      studentId,
      studentName: student?.fullName || student?.name || "Unknown",
      classGrade: student?.classGrade || "",
      reasons,
      attendanceRate,
      markedDays,
      overdueFees,
      overdueAmount,
      currentTermAvg,
      previousTermAvg,
      marksDrop,
    });
  }

  // Most urgent first: most reasons, then lowest attendance.
  flags.sort((a, b) => {
    if (b.reasons.length !== a.reasons.length) return b.reasons.length - a.reasons.length;
    const ar = a.attendanceRate ?? 100;
    const br = b.attendanceRate ?? 100;
    return ar - br;
  });
  return flags;
}

export interface EarlyWarningRunOptions {
  currentTerm?: string | null;
  previousTerm?: string | null;
  today?: string;
  thresholds?: Partial<EarlyWarningThresholds>;
}

export class EarlyWarningService {
  private studentRepo: StudentRepository;
  private attendanceRepo: AttendanceRepository;
  private feesRepo: FeesRepository;
  private marksRepo: MarksRepository;

  constructor(
    studentRepo?: StudentRepository,
    attendanceRepo?: AttendanceRepository,
    feesRepo?: FeesRepository,
    marksRepo?: MarksRepository
  ) {
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.attendanceRepo = attendanceRepo ?? new AttendanceRepository();
    this.feesRepo = feesRepo ?? new FeesRepository();
    this.marksRepo = marksRepo ?? new MarksRepository();
  }

  async runEarlyWarning(tenantId: string, options?: EarlyWarningRunOptions): Promise<EarlyWarningFlag[]> {
    const today = options?.today ?? getKarachiDateString();
    const thresholds: EarlyWarningThresholds = {
      ...DEFAULT_EARLY_WARNING_THRESHOLDS,
      ...(options?.thresholds ?? {}),
    };
    const windowStart = new Date(`${today}T00:00:00Z`);
    windowStart.setUTCDate(windowStart.getUTCDate() - thresholds.windowDays);
    const windowStartStr = windowStart.toISOString().slice(0, 10);

    const [students, attendance, fees, currentMarks, previousMarks] = await Promise.all([
      this.studentRepo.findAll(tenantId),
      this.attendanceRepo
        .findWithFilters(tenantId, { dateRange: { gte: windowStartStr, lte: today } })
        .catch((e) => {
          logger.error("[EarlyWarningService] attendance fetch failed", { metadata: { error: e } });
          return [];
        }),
      this.feesRepo.findWithFilters(tenantId, { paid: false }).catch((e) => {
        logger.error("[EarlyWarningService] fees fetch failed", { metadata: { error: e } });
        return [];
      }),
      options?.currentTerm
        ? this.marksRepo.findWithFilters(tenantId, { term: options.currentTerm }).catch(() => [])
        : Promise.resolve([] as any[]),
      options?.previousTerm
        ? this.marksRepo.findWithFilters(tenantId, { term: options.previousTerm }).catch(() => [])
        : Promise.resolve([] as any[]),
    ]);

    return computeEarlyWarnings({
      students: students as any[],
      attendance: attendance as any[],
      fees: fees as any[],
      marks: [...(currentMarks as any[]), ...(previousMarks as any[])],
      currentTerm: options?.currentTerm,
      previousTerm: options?.previousTerm,
      today,
      thresholds,
    });
  }
}

export const earlyWarningService = new EarlyWarningService();
