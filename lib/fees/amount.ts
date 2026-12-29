// Audit 29 Dec 2026 (round 2): an explicit fee of Rs 0 (free/concession
// student, or a Fee Entry typed as 0) kept reverting to Rs 5,000 after
// reload. Every `value || 5000` fallback treats 0 as "missing". These
// helpers distinguish missing (undefined/null/"") from explicit 0.
export const DEFAULT_MONTHLY_FEE = 5000;

export function isMissingAmount(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** Amount to assess: explicit 0 stays 0; only missing defaults. */
export function resolveFeeAmount(value: unknown, fallback = DEFAULT_MONTHLY_FEE): number {
  if (isMissingAmount(value)) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** First present amount among candidates (0 counts as present). */
export function firstFeeAmount(...values: unknown[]): number {
  for (const v of values) {
    if (!isMissingAmount(v) && Number.isFinite(Number(v))) return Number(v);
  }
  return DEFAULT_MONTHLY_FEE;
}
