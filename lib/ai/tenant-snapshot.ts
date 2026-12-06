// lib/ai/tenant-snapshot.ts
import { TenantRepository } from "@/repositories/tenant.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { computeFeeSummary, filterFeesByMonth } from "@/lib/aggregations/shared-metrics";
import { normalizePersonName } from "@/lib/utils/normalization";

/** One class's live enrolment, with its per-section breakdown. */
export interface ClassBreakdown {
  label: string;
  total: number;
  sections: { section: string; count: number }[];
}

/** Live enrolment for a tenant; `total` is null when the student list could not be loaded. */
export interface EnrollmentSummary {
  total: number | null;
  classes: ClassBreakdown[];
}

/** Build the enrolment summary from the LIVE student list — never a hardcoded count. */
export function summarizeEnrollment(students: readonly any[]): EnrollmentSummary {
  const classMap = new Map<string, { total: number; sections: Map<string, number> }>();
  for (const s of students as any[]) {
    const cls = formatClassLabel(s.classGrade || s.className || "Class 1");
    const sec = cleanSectionName(s.section || s.sectionName || "A");
    if (!classMap.has(cls)) {
      classMap.set(cls, { total: 0, sections: new Map() });
    }
    const entry = classMap.get(cls)!;
    entry.total += 1;
    entry.sections.set(sec, (entry.sections.get(sec) || 0) + 1);
  }

  // Sort classes numerically (Class 1 ... Class 10)
  const classes: ClassBreakdown[] = Array.from(classMap.entries())
    .sort((a, b) => {
      const numA = parseInt(a[0].replace(/\D/g, ""), 10) || 0;
      const numB = parseInt(b[0].replace(/\D/g, ""), 10) || 0;
      return numA - numB;
    })
    .map(([label, info]) => ({
      label,
      total: info.total,
      sections: Array.from(info.sections.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([section, count]) => ({ section, count })),
    }));

  return { total: students.length, classes };
}

/** Live enrolment summary for a tenant; `total` is null when the list cannot be loaded. */
export async function getEnrollmentSummary(tenantId: string): Promise<EnrollmentSummary> {
  const studentRepo = new StudentRepository();
  const students = await studentRepo.findAll(tenantId).catch(() => null);
  if (students === null) return { total: null, classes: [] };
  return summarizeEnrollment(students as any[]);
}

/** "- Class 1: 44 students (Section A: 15, Section B: 15, Section C: 14)". */
export function formatClassBreakdownLine(c: ClassBreakdown): string {
  const secList = c.sections.map((s) => `Section ${s.section}: ${s.count}`).join(", ");
  return `- ${c.label}: ${c.total} ${c.total === 1 ? "student" : "students"} (${secList})`;
}

/** One-line enrolment for briefings — live figures, or an honest "unavailable". */
export function formatEnrollmentLine(summary: EnrollmentSummary): string {
  if (summary.total === null) {
    return "Enrollment: unavailable — the live student list could not be loaded.";
  }
  if (summary.total === 0) return "Enrollment: no students on file.";
  const parts = summary.classes.map(
    (c) =>
      `${c.label}: ${c.total} ${c.total === 1 ? "student" : "students"} (${c.sections
        .map((s) => `Section ${s.section}: ${s.count}`)
        .join(", ")})`
  );
  return `Enrollment: ${summary.total} active students enrolled — ${parts.join(", ")}.`;
}

/** Find one class in the summary by a free-text query ("class 1", "grade 1", "1"). */
export function findClassBreakdown(summary: EnrollmentSummary, query: string): ClassBreakdown | null {
  const num = (String(query).match(/\d+/) || [])[0];
  if (!num) return null;
  return summary.classes.find((c) => (c.label.match(/\d+/) || [])[0] === num) ?? null;
}

/** Live fee figures for a tenant; `totalRecords` is null when the records could not be loaded. */
export interface FeeFigures {
  totalRecords: number | null;
  totalCollected: number;
  totalPending: number;
  grossTotal: number;
  /** Fee records with an unpaid status. */
  pendingCount: number;
  /** Most common feeMonth among the records, e.g. "November 2026"; null when none. */
  monthLabel: string | null;
}

function emptyFeeFigures(): FeeFigures {
  return {
    totalRecords: null,
    totalCollected: 0,
    totalPending: 0,
    grossTotal: 0,
    pendingCount: 0,
    monthLabel: null,
  };
}

/**
 * Build the fee figures from the LIVE fee records via the shared computeFeeSummary.
 *
 * Month-scoped: the figures describe the most common feeMonth among the
 * records (the monthLabel the briefing prints), NOT all months summed
 * together. Before this fix the briefing said "For December 2026, Total
 * fees assessed Rs 490,000 across 98 fee records" — November + December
 * combined under a December label. Now the label and the figures agree
 * by construction (December 2026: 49 records, Rs 245,000 assessed).
 * Records with no feeMonth at all keep the old all-records behaviour,
 * and the label is then null.
 */
export function summarizeFees(records: readonly any[]): FeeFigures {
  const monthCounts = new Map<string, number>();
  for (const r of records as any[]) {
    const m = (r.feeMonth || r.financial?.feeMonth || r.month || "").toString().trim();
    if (m) monthCounts.set(m, (monthCounts.get(m) || 0) + 1);
  }
  let monthLabel: string | null = null;
  let best = 0;
  for (const [m, n] of monthCounts) {
    if (n > best) {
      best = n;
      monthLabel = m;
    }
  }
  // Scope the figures to the labelled month so "For {month}, ..." reports
  // that month's figures, not every month summed together. The shared
  // month matcher is the same one the Dashboard and Analytics use.
  const monthRecords = monthLabel
    ? filterFeesByMonth(records as any[], monthLabel)
    : (records as any[]);
  const summary = computeFeeSummary(monthRecords);
  const pendingCount = monthRecords.filter(
    (r) => (r.status || r.financial?.status || "").toString().toLowerCase().trim() !== "paid"
  ).length;
  return {
    totalRecords: summary.totalRecords,
    totalCollected: summary.totalCollected,
    totalPending: summary.totalPending,
    grossTotal: summary.grossTotal,
    pendingCount,
    monthLabel,
  };
}

/** Live fee figures for a tenant; `totalRecords` is null when the records cannot be loaded. */
export async function getFeeFigures(tenantId: string): Promise<FeeFigures> {
  const feesRepo = new FeesRepository();
  const records = await feesRepo.findAll(tenantId).catch(() => null);
  if (records === null) return emptyFeeFigures();
  return summarizeFees(records as any[]);
}

function formatRs(n: number): string {
  return `Rs. ${n.toLocaleString("en-US")}`;
}

/** One-paragraph fee summary for briefings — live figures, or an honest "unavailable". */
export function formatFeeLine(figures: FeeFigures): string {
  if (figures.totalRecords === null) {
    return "Fee figures are unavailable — the live fee records could not be loaded.";
  }
  if (figures.totalRecords === 0) {
    return "There are no fee records on file, so no fee figures to report.";
  }
  const assessed = `Total fees assessed are ${formatRs(figures.grossTotal)} across ${figures.totalRecords} fee records`;
  const collected = `Total collected to date is ${formatRs(figures.totalCollected)}, with ${formatRs(figures.totalPending)} pending across ${figures.pendingCount} accounts`;
  if (figures.monthLabel) {
    return `For ${figures.monthLabel}, ${assessed}. ${collected.charAt(0).toUpperCase()}${collected.slice(1)}.`;
  }
  return `${assessed.charAt(0).toUpperCase()}${assessed.slice(1)}. ${collected.charAt(0).toUpperCase()}${collected.slice(1)}.`;
}

/** Short fee fragment for greetings, e.g. "<Month> fees: Rs. <collected> collected, Rs. <pending> pending." */
export function formatFeeShort(figures: FeeFigures): string {
  if (figures.totalRecords === null) return "Fee figures are unavailable right now.";
  if (figures.totalRecords === 0) return "No fee records on file.";
  const label = figures.monthLabel ? `${figures.monthLabel} fees` : "Fees";
  return `${label}: ${formatRs(figures.totalCollected)} collected, ${formatRs(figures.totalPending)} pending.`;
}



/** Minimal shape of a staff record needed to describe the live roster. */
export interface StaffRosterMember {
  employeeId?: string | null;
  personnelNo?: string | null;
  fullName?: string | null;
  designation?: string | null;
}

export interface StaffRosterSummary {
  count: number;
  ids: string[];
  /** "(Sequential IDs STF-001 through STF-010)" only when the IDs really are an unbroken run, else "(Employee IDs: ...)". */
  idPhrase: string;
  /** "Name (ID, Designation), ..." — "" when the roster is empty. */
  rosterLine: string;
  /** One-sentence header for the snapshot, e.g. "Active Staff Members: 10 (Employee IDs: ...)". */
  header: string;
  /** Full one-paragraph summary for snapshot / fallback use. */
  summary: string;
}

/** The employee ID a staff record is actually filed under (never invented). */
export function staffIdOf(member: StaffRosterMember): string {
  return member.employeeId?.trim() || member.personnelNo?.trim() || "no ID on file";
}

/**
 * Describe a set of employee IDs honestly: claim a sequential run only when
 * the IDs really are STF-001..STF-00N with no gaps (N31: after STF-002 was
 * deleted the roster is NOT sequential, so the old claim was false).
 */
export function describeStaffIds(ids: string[]): string {
  const numbers = ids.map((id) => {
    const m = /^STF-(\d+)$/.exec(id);
    return m ? parseInt(m[1], 10) : null;
  });
  if (numbers.length > 0 && numbers.every((n) => n !== null)) {
    const sorted = [...(numbers as number[])].sort((a, b) => a - b);
    const sequential = sorted[0] === 1 && sorted.every((n, i) => n === sorted[0] + i);
    if (sequential) {
      const last = `STF-${String(sorted[sorted.length - 1]).padStart(3, "0")}`;
      return `(Sequential IDs STF-001 through ${last})`;
    }
  }
  return `(Employee IDs: ${ids.join(", ")})`;
}

/** Build the staff summary from the LIVE roster — never a hardcoded count or ID range. */
export function summarizeStaffRoster(staff: readonly StaffRosterMember[]): StaffRosterSummary {
  if (staff.length === 0) {
    return {
      count: 0,
      ids: [],
      idPhrase: "",
      rosterLine: "",
      header: "Active Staff Members: none on file.",
      summary: "Active Staff Members: none on file.",
    };
  }
  const sorted = [...staff].sort((a, b) =>
    staffIdOf(a).localeCompare(staffIdOf(b), undefined, { numeric: true })
  );
  const ids = sorted.map(staffIdOf);
  const idPhrase = describeStaffIds(ids);
  const rosterLine = sorted
    .map((s) => {
      // B22 follow-up — StaffRepository.findAll returns raw Firestore docs
      // and never passes through the staff mapper, so the stored value can
      // still be lowercase ("ghzandar Ali"). Normalise here (B22's shared
      // normalizePersonName) so the Copilot / Assistant rosters show the
      // same title-cased name as the staff list. Display-only.
      const name = normalizePersonName(s.fullName || "") || "Unnamed staff member";
      const designation = (s.designation || "").trim();
      return `${name} (${staffIdOf(s)}${designation ? `, ${designation}` : ""})`;
    })
    .join(", ");
  return {
    count: staff.length,
    ids,
    idPhrase,
    rosterLine,
    header: `Active Staff Members: ${staff.length} ${idPhrase}`,
    summary: `Active Staff Members: ${staff.length} ${idPhrase}. Roster: ${rosterLine}.`,
  };
}

/** Live staff roster summary for a tenant; throws when the roster cannot be loaded. */
export async function getStaffRosterSummary(tenantId: string): Promise<StaffRosterSummary> {
  const staffRepo = new StaffRepository();
  const staff = await staffRepo.findAll(tenantId);
  return summarizeStaffRoster(staff as StaffRosterMember[]);
}

export async function getTenantContextSnapshot(tenantId: string): Promise<string> {
  try {
    const tenantRepo = new TenantRepository();
    const studentRepo = new StudentRepository();
    const staffRepo = new StaffRepository();
    const feesRepo = new FeesRepository();

    const [tenant, students, staff, fees] = await Promise.all([
      tenantRepo.findById(tenantId, tenantId).catch(() => null),
      // null (not []) on failure so a failed load is never reported as an empty list
      studentRepo.findAll(tenantId).catch(() => null),
      // null (not []) on failure so a failed load is never reported as an empty roster
      staffRepo.findAll(tenantId).catch(() => null),
      // null (not []) on failure so a failed load is never reported as zero fees
      feesRepo.findAll(tenantId).catch(() => null),
    ]);

    const schoolName = tenant?.name || "Government High School Sahiwal";
    // N31 follow-up: enrolment comes from the LIVE student list only — never the
    // old hardcoded "50 students (Class 1: 45...)" fallback when the load fails.
    const enrollment: EnrollmentSummary =
      students === null ? { total: null, classes: [] } : summarizeEnrollment(students as any[]);
    // N31: staff count, IDs and names come from the live roster only — never
    // the old hardcoded "10 staff, STF-001 through STF-010" (STF-002 is deleted).
    const staffRoster = staff === null ? null : summarizeStaffRoster(staff as StaffRosterMember[]);
    const staffHeader = staffRoster
      ? staffRoster.header
      : "Active Staff Members: roster unavailable — the live staff list could not be loaded.";
    const staffSection = staffRoster
      ? staffRoster.summary
      : "Staff roster unavailable — the live staff list could not be loaded.";

    const enrollmentSection =
      enrollment.total === null
        ? "Enrollment breakdown unavailable — the live student list could not be loaded."
        : enrollment.total === 0
          ? "No students on file."
          : `${enrollment.classes.map(formatClassBreakdownLine).join("\n")}\nTotal: ${enrollment.total} ${enrollment.total === 1 ? "student" : "students"}`;

    // N31 follow-up: fee figures come from the LIVE fee records via the shared
    // computeFeeSummary — never the old hardcoded "Rs. 5,000 collected (Ahmed
    // Shah...), Rs. 245,000 pending across 49 students".
    const feeFigures: FeeFigures =
      fees === null ? emptyFeeFigures() : summarizeFees(fees as any[]);
    const financeSection =
      feeFigures.totalRecords === null
        ? "Fee figures unavailable — the live fee records could not be loaded."
        : feeFigures.totalRecords === 0
          ? "No fee records on file."
          : `Assessed Fees: ${formatRs(feeFigures.grossTotal)} across ${feeFigures.totalRecords} fee records\nTotal Collected so far: ${formatRs(feeFigures.totalCollected)}\nTotal Pending: ${formatRs(feeFigures.totalPending)} (${feeFigures.pendingCount} pending accounts)`;

    return `
=== LIVE SCHOOL CONTEXT SNAPSHOT ===
- School / Institution: ${schoolName}
- Current Academic Year: 2026-2027
- Enrolled Students: ${enrollment.total === null ? "unavailable — the live student list could not be loaded" : enrollment.total}
- ${staffHeader}
- Current Term: 1st Term / Final Exams 2026-2027

STUDENT ENROLLMENT BY CLASS & SECTION:
${enrollmentSection}

STAFF MEMBERS:
${staffSection}

FINANCE & FEE SUMMARY:
${financeSection}

CRITICAL INSTRUCTION FOR RESPONSES:
When asked questions regarding student numbers, class sizes, or section rosters, ALWAYS give the exact breakdown from the STUDENT ENROLLMENT section above. When asked about fee collection or financial metrics, report exactly the figures from the FINANCE & FEE SUMMARY section above. Never invent a figure, and never state that a breakdown is unavailable when the sections above list it — but if a section says its data could not be loaded, say so honestly instead of guessing. Format all responses in clean, polite prose without leaking raw markdown symbols like '---' or '###'.
====================================
    `.trim();
  } catch {
    return "School: Government High School Sahiwal, Academic Year: 2026-2027, Total Students: unavailable (snapshot failed to load), Total Staff: unavailable (snapshot failed to load)";
  }
}
