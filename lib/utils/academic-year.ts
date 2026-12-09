// lib/utils/academic-year.ts
// Pure academic-year helpers (no I/O). Single source of truth for how an
// academic-year name is derived from a date and how free-form input is
// normalised — see T2 (EDUPILOT remediation). The Pakistani school session
// starts in April: the session running April of one year to March of the
// next is named for those two years.

/**
 * Derive the academic-year name for a date.
 * @param date the date to derive from (defaults to today when omitted by callers)
 * @param startMonth 1-based month the session starts in (default 4 = April)
 * @returns always a four-digit start year, a hyphen, and the following year
 */
export function deriveAcademicYearName(date: Date, startMonth = 4): string {
  const month = date.getMonth() + 1; // getMonth() is 0-based
  const year = date.getFullYear();
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/**
 * Normalise free-form academic-year input to startYear-endYear form.
 * Accepts a bare year, a two-digit end year, a four-digit end year, or a
 * slash separator (with surrounding whitespace). Returns null for anything
 * else — including a year range that is not exactly one session long.
 */
export function normalizeAcademicYearName(input: string): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (trimmed === "") return null;

  const bareYear = /^(\d{4})$/.exec(trimmed);
  if (bareYear) {
    const start = Number(bareYear[1]);
    return `${start}-${start + 1}`;
  }

  const ranged = /^(\d{4})[-/](\d{2}|\d{4})$/.exec(trimmed);
  if (ranged) {
    const start = Number(ranged[1]);
    const endRaw = ranged[2];
    const end = endRaw.length === 2 ? 2000 + Number(endRaw) : Number(endRaw);
    if (end !== start + 1) return null;
    return `${start}-${end}`;
  }

  return null;
}
