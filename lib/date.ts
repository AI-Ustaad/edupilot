export function formatDate(
  date: Date | string,
  timezone: string,
  options?: Intl.DateTimeFormatOptions
): string {
  const defaultOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  };
  return new Intl.DateTimeFormat('en-US', {
    ...defaultOptions,
    ...options,
    timeZone: timezone,
  }).format(new Date(date));
}

export function now(): Date {
  return new Date();
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Fee History date (Student 360): FeeEntity has no `date` field — the
 * payment date lives in `paidAt` (flat or financial.paidAt), with
 * `createdAt` as the fallback (same resolution as the Fees ledger).
 * Returns "22 Nov 2026" (en-GB) or "N/A" when no parseable date exists.
 */
export function formatFeeHistoryDate(f: {
  paidAt?: string | Date | null;
  financial?: { paidAt?: string | Date | null };
  createdAt?: string | Date | null;
  metadata?: { createdAt?: string | Date | null };
}): string {
  const raw = f.paidAt || f.financial?.paidAt || f.createdAt || f.metadata?.createdAt || "";
  if (!raw) return "N/A";
  const d = new Date(raw);
  return Number.isNaN(d.getTime())
    ? "N/A"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
