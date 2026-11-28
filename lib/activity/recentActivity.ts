// lib/activity/recentActivity.ts
// M2 — presentation helpers for the Dashboard "Recent Activity" feed, which
// renders the latest audit-log events (GET /api/v1/audit). Kept pure so the
// formatting is unit-testable without rendering the Dashboard.

/** "student.created" -> "Student created"; unknown/missing action -> "Activity". */
export function formatAuditAction(action: string | undefined | null): string {
  if (!action || typeof action !== "string") return "Activity";
  const cleaned = action.replace(/[._-]+/g, " ").trim();
  if (!cleaned) return "Activity";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function parseActivityTime(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof (value as any)?.toDate === "function") {
    const d = (value as any).toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** "28 Nov 2026, 05:30 PM" (en-GB); "N/A" when the timestamp is missing/unparseable. */
export function formatActivityTime(value: unknown): string {
  const d = parseActivityTime(value);
  if (!d) return "N/A";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}
