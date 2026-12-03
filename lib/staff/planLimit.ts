// lib/staff/planLimit.ts
// Add Staff plan-limit status (3 Dec 2026 audit: Add Staff failed with a
// bare 403 and the form never said the Free plan was full at 10/10 staff).
//
// The server enforces the limit (POST /api/v1/staff → checkStaffQuota →
// QuotaExceededException → 403 "Plan limit reached (10/10)..."), so this
// client-side check is a pre-submit courtesy, never the enforcement: it
// reads the same GET /api/v1/subscriptions payload the Billing page uses
// (usage.staff + plan.maxStaff) and, when the tenant is at its staff
// ceiling, tells the user honestly BEFORE they fill the form — and the
// Save button stays disabled. If the payload is missing either number
// the status is unknown and the form stays usable (fail open; the server
// remains the authority and its error is surfaced by the page banner).

export interface StaffPlanLimitStatus {
  /** Staff records currently counted by the subscription endpoint. */
  staffUsed: number;
  /** Staff seats on the tenant's plan. */
  maxStaff: number;
  /** Plan id as reported by the subscription endpoint ("free", ...). */
  planId: string;
  /** Plan display name when the endpoint provides one. */
  planName: string;
  /** True when staffUsed has reached (or passed) maxStaff. */
  atLimit: boolean;
  /** False when the payload lacked the numbers to decide — fail open. */
  known: boolean;
  /** Honest at-limit message, or null when not at the limit / unknown. */
  message: string | null;
}

function toFiniteNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(n) ? n : null;
}

export function resolveStaffPlanLimit(subData: unknown): StaffPlanLimitStatus {
  const data = (subData ?? {}) as Record<string, any>;
  const usage = (data.usage ?? {}) as Record<string, any>;
  const plan = (data.plan ?? {}) as Record<string, any>;
  const limits = (data.limits ?? {}) as Record<string, any>;

  const staffUsed = toFiniteNumber(usage.staff);
  const maxStaff =
    toFiniteNumber(plan.maxStaff) ??
    toFiniteNumber(limits.staff) ??
    toFiniteNumber(limits.maxStaff);
  const planId = typeof data.planId === "string" && data.planId ? data.planId : "free";
  const planName =
    typeof plan.name === "string" && plan.name
      ? plan.name
      : planId.charAt(0).toUpperCase() + planId.slice(1);

  if (staffUsed === null || maxStaff === null) {
    return { staffUsed: staffUsed ?? 0, maxStaff: maxStaff ?? 0, planId, planName, atLimit: false, known: false, message: null };
  }

  const atLimit = staffUsed >= maxStaff;
  return {
    staffUsed,
    maxStaff,
    planId,
    planName,
    atLimit,
    known: true,
    message: atLimit
      ? `Staff limit reached (${staffUsed}/${maxStaff}) on the ${planName} plan — new staff cannot be added. Upgrade your plan or remove a staff member first.`
      : null,
  };
}
