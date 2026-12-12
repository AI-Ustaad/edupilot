// lib/utils/billingMonth.ts
//
// Client-safe current-month helpers for the Fees and Payroll pages.
//
// 12 Dec 2026 audit: both pages hardcoded useState("November 2026") and a
// fixed 2026 option list, so in December they opened on November (and in
// January 2027 the current month would not even be selectable). The
// dashboard was fixed earlier (N39, resolveLatestBillingMonth in
// services/fees.service.ts) but that module is server-side; these helpers
// are the shared client-safe equivalent. Month labels use the tenant
// timezone (Asia/Karachi) so the default matches the school's calendar
// even when the viewer's device is in another timezone.

export const BILLING_MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export const TENANT_TIME_ZONE = "Asia/Karachi";

/** Year/month (1-12) of `now` in the tenant timezone. */
export function tenantYearMonth(
  now: Date = new Date(),
  timeZone: string = TENANT_TIME_ZONE
): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { year, month };
}

/** "December 2026" for the current tenant month. */
export function currentMonthLabel(now: Date = new Date()): string {
  const { year, month } = tenantYearMonth(now);
  return `${BILLING_MONTH_NAMES[month - 1]} ${year}`;
}

function labelFor(year: number, month: number): string {
  return `${BILLING_MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Month options around today: `past` months back through `future` months
 * ahead, chronological. Defaults cover a full year either way so fee
 * generation for next month and last year's ledger both stay reachable.
 */
export function monthOptions(
  now: Date = new Date(),
  past = 12,
  future = 12
): string[] {
  const { year, month } = tenantYearMonth(now);
  const base = year * 12 + (month - 1);
  const options: string[] = [];
  for (let offset = -past; offset <= future; offset++) {
    const total = base + offset;
    options.push(labelFor(Math.floor(total / 12), (total % 12) + 1));
  }
  return options;
}

/** Same window, newest first (Payroll's historical ordering). */
export function monthOptionsDescending(
  now: Date = new Date(),
  past = 12,
  future = 1
): string[] {
  return monthOptions(now, past, future).reverse();
}
