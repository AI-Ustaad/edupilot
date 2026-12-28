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
 * `createdAt` as the fallback for PAID rows only (same resolution as the
 * Fees ledger). A pending/unpaid row has no payment date, so it shows
 * "N/A" — never the record-creation date, which would read as a payment
 * date. Returns "22 Nov 2026" (en-GB) or "N/A" when no date applies.
 */
export function formatFeeHistoryDate(f: {
  paidAt?: string | Date | null;
  financial?: { paidAt?: string | Date | null; amountPaid?: number | null; status?: string | null };
  createdAt?: string | Date | null;
  metadata?: { createdAt?: string | Date | null };
  status?: string | null;
  amountPaid?: number | null;
}): string {
  const paymentDate = f.paidAt || f.financial?.paidAt || "";
  const collected = Number(f.amountPaid ?? f.financial?.amountPaid ?? 0);
  const status = (f.status || f.financial?.status || "").toLowerCase();
  const isPaid = status === "paid" || collected > 0 || !!paymentDate;
  const raw = paymentDate || (isPaid ? f.createdAt || f.metadata?.createdAt || "" : "");
  if (!raw) return "N/A";
  const d = new Date(raw);
  return Number.isNaN(d.getTime())
    ? "N/A"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * Audit 27 Dec 2026: Firestore timestamps arrive as
 * { _seconds, _nanoseconds } (or { seconds }) objects; String(value)
 * rendered "[object Ob..." in the Report Builder run list. Format any
 * date-like value safely, "—" when unparseable.
 */
export function formatDateValue(value: unknown): string {
  if (!value) return "—";
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === "string" || typeof value === "number") date = new Date(value);
  else if (typeof value === "object") {
    const v = value as any;
    if (typeof v.toDate === "function") date = v.toDate();
    else if (typeof v._seconds === "number") date = new Date(v._seconds * 1000);
    else if (typeof v.seconds === "number") date = new Date(v.seconds * 1000);
  }
  if (!date || Number.isNaN(date.getTime())) return "—";
  return date.toISOString().slice(0, 10);
}
