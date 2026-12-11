/**
 * Approved-leave helpers for staff attendance (N24).
 *
 * The staff-attendance page used to mark EVERY active staff member Present
 * on "Mark All Present" because it never looked at leave data at all — so a
 * staff member with an approved leave (e.g. Iqra Qureshi, 26 Nov) was marked
 * Present. These pure helpers connect approved leaves to attendance:
 * staff on an approved leave covering the selected date are marked On Leave,
 * never Present.
 */

/** The tenant timezone every "today" / leave-date read uses. */
export const TENANT_TIME_ZONE = "Asia/Karachi";

/**
 * Today as "YYYY-MM-DD" in the tenant timezone. The old
 * `new Date().toISOString().slice(0, 10)` is the UTC date, which is
 * still yesterday in Karachi between 00:00 and 05:00 PKT — an approved
 * leave covering the PKT day was missed (or yesterday's still counted)
 * in that window.
 */
export function tenantToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TENANT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export type AttendanceStatus = "present" | "absent" | "late" | "leave" | "not_marked";

export interface LeaveLike {
  teacherId?: string;
  staffId?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  [key: string]: unknown;
}

export interface StaffLike {
  staffId?: string;
  id?: string;
  [key: string]: unknown;
}

export interface AttendanceEntry {
  status: AttendanceStatus;
  remarks: string;
}

/**
 * Normalise a stored date to its "YYYY-MM-DD" day part, or null when the
 * value is missing/malformed. Leave dates are stored as "YYYY-MM-DD"
 * strings, but ISO datetimes ("2026-11-26T00:00:00.000Z") are tolerated.
 *
 * 10 Dec 2026 re-audit #16: a zoned ISO datetime is read in the TENANT
 * timezone (Asia/Karachi), never by slicing the UTC date part. A leave
 * stored as a Firestore Timestamp at PKT-midnight serializes to 19:00Z
 * the previous day, so the old slice read the leave a day early — the
 * exact shape of the live inversion (a leave ending 9 Dec still covering
 * 10 Dec, or a leave covering 10 Dec not covering it). Plain date strings
 * and naive datetimes pass through exactly as written.
 */
export function normalizeDay(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (/[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: TENANT_TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(parsed);
      const get = (type: string) => parts.find((p) => p.type === type)?.value;
      const day = `${get("year")}-${get("month")}-${get("day")}`;
      return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
    } catch {
      return null;
    }
  }
  const day = raw.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** Inclusive range check: is `date` inside [startDate, endDate]? A missing endDate means a single-day leave. */
export function isDateWithinLeave(date: string, startDate?: string | null, endDate?: string | null): boolean {
  const day = normalizeDay(date);
  const start = normalizeDay(startDate);
  if (!day || !start) return false;
  const end = normalizeDay(endDate) || start;
  // ISO date strings sort lexicographically, so string comparison is exact.
  return day >= start && day <= end;
}

/**
 * Staff ids with an APPROVED leave covering `date`. Pending/rejected leaves
 * never count, and a leave with no usable dates never counts.
 */
export function getStaffOnApprovedLeave(leaves: LeaveLike[] | null | undefined, date: string): Set<string> {
  const ids = new Set<string>();
  for (const leave of leaves ?? []) {
    // 10 Dec 2026 re-audit #16: trim before comparing — a stored status
    // with trailing whitespace ("approved ") is approved, not unknown.
    if (String(leave.status || "").trim().toLowerCase() !== "approved") continue;
    const id = leave.teacherId || leave.staffId;
    if (!id) continue;
    if (isDateWithinLeave(date, leave.startDate, leave.endDate)) {
      ids.add(String(id));
    }
  }
  return ids;
}

/**
 * "Mark All Present" with approved leave respected: staff on approved leave
 * are marked On Leave, everyone else Present. Existing remarks are kept.
 * Returns the new entries map plus how many staff were marked On Leave.
 */
export function applyMarkAllPresent(
  activeStaff: StaffLike[],
  entries: Record<string, AttendanceEntry>,
  onLeaveStaffIds: Set<string>
): { entries: Record<string, AttendanceEntry>; onLeaveCount: number } {
  const updated: Record<string, AttendanceEntry> = { ...entries };
  let onLeaveCount = 0;
  for (const staff of activeStaff) {
    const sid = staff.staffId || staff.id;
    if (!sid) continue;
    if (onLeaveStaffIds.has(String(sid))) {
      updated[sid] = { status: "leave", remarks: updated[sid]?.remarks || "" };
      onLeaveCount++;
    } else {
      updated[sid] = { status: "present", remarks: updated[sid]?.remarks || "" };
    }
  }
  return { entries: updated, onLeaveCount };
}

/**
 * How many of `staff` are on an approved leave covering `date`
 * (default: today in the tenant timezone) — the ONE on-leave count
 * every surface shows.
 *
 * 11 Dec 2026 live check (item 4): Staff Attendance showed On Leave 1
 * (approved leave covering 2026-12-11) while the Dashboard Staff
 * Overview and the directory heading showed 0, because those counted
 * the staff record's `status === "on-leave"` field — which approving a
 * leave never sets — instead of the approved leave records Staff
 * Attendance reads. A person with two overlapping approved leaves
 * counts once; a leave for someone not in `staff` (deleted / other
 * tenant / filtered out) counts never, and neither does a leave for
 * a non-active record (terminated / resigned / suspended / status
 * "on-leave"): Staff Attendance lists status-active staff only, so
 * counting anyone else would re-open the disagreement. Leave rows
 * key the person by
 * staff doc id, but legacy rows may carry the employeeId, so both
 * (plus the nested professional/identity copies) match.
 */
export function countStaffOnApprovedLeave(
  staff: StaffLike[] | null | undefined,
  leaves: LeaveLike[] | null | undefined,
  date: string = tenantToday()
): number {
  const onLeaveIds = getStaffOnApprovedLeave(leaves, date);
  if (onLeaveIds.size === 0) return 0;
  let count = 0;
  for (const person of staff ?? []) {
    const status = String(person.status || "active").trim().toLowerCase();
    if (status !== "active") continue;
    const professional = (person.professional || {}) as Record<string, unknown>;
    const identity = (person.identity || {}) as Record<string, unknown>;
    const candidates = [
      person.id,
      person.staffId,
      person.employeeId,
      professional.employeeId,
      identity.employeeId,
    ];
    if (candidates.some((c) => c !== undefined && c !== null && onLeaveIds.has(String(c)))) {
      count++;
    }
  }
  return count;
}
