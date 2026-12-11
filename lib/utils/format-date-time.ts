// lib/utils/format-date-time.ts
// Stored-date parsing/formatting for values that may arrive in any of
// the shapes Firestore + JSON produce:
//   ISO string | epoch millis | Date | Firestore Timestamp ({toDate()})
//   | serialized Timestamp ({_seconds,_nanoseconds} or {seconds,nanoseconds})
// Anything missing/unparseable returns null — callers render a dash,
// never "Invalid Date" (the /admin/alerts delivery log did exactly
// that: createdAt is a Firestore server timestamp, the repository
// returned it unserialized, and new Date(object) is Invalid).

export function parseStoredDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Epoch seconds vs millis: current-era seconds are ~1.7e9,
    // millis ~1.7e12. Treat < 1e11 as seconds.
    const ms = value < 1e11 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "object") {
    const v = value as {
      toDate?: unknown;
      _seconds?: unknown;
      _nanoseconds?: unknown;
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    if (typeof v.toDate === "function") {
      try {
        const d = (v.toDate as () => Date)();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    const seconds =
      typeof v._seconds === "number" ? v._seconds : typeof v.seconds === "number" ? v.seconds : null;
    if (seconds !== null) {
      const nanos =
        typeof v._nanoseconds === "number"
          ? v._nanoseconds
          : typeof v.nanoseconds === "number"
            ? v.nanoseconds
            : 0;
      const d = new Date(seconds * 1000 + Math.floor(nanos / 1e6));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

/** Locale date-time for display; honest dash for missing/legacy values. */
export function formatDateTime(value: unknown, fallback = "—"): string {
  const d = parseStoredDate(value);
  return d ? d.toLocaleString() : fallback;
}
