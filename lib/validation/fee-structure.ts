// lib/validation/fee-structure.ts
// Fee-structure validation hole (live-verified 29 Nov 2026): on
// /fees/structure, setting the Class 1 fee to -1 and saving was ACCEPTED
// as Rs 1 with the success banner "Fee structure saved successfully!
// Active student fees updated." — and it mutated real fee data (the
// canonical Class 1 tuition briefly became Rs 1 before the verifier
// restored it to Rs 5,000).
//
// Root cause, in two halves (no Math.abs anywhere in the repo — the "Rs 1"
// came from the input handler, not an abs):
//  1. Client: handleClassFeeChange / handleCategoryAmountChange used
//     `Number(val) || 0`. Typing "-1" keystroke by keystroke: "-" parses
//     to NaN, so `|| 0` silently reset the field to 0; then "1" appended
//     to make "01" = 1. The minus was swallowed with no error, and
//     handleSave posted whatever was in state with no validation at all.
//     (Pasting "-1" in one go landed as -1 in state and was posted.)
//  2. Server: POST /api/v1/fees/structure had NO validation —
//     `amount: Number(cf.amount) || 5000` stores any number a caller
//     sends (a pasted -1 would be stored as -1; a 0 class fee would be
//     silently coerced to 5000, a 0 category to 0).
//
// V2 REGRESSION (live-verified 3 Dec 2026 — the #56 fix did NOT hold):
// the auditor entered -100 for Class 1 and it saved as Rs 100 with the
// same success banner. The v1 fix was defeated by the browser, not by
// the validator: the inputs stayed `type="number"`, and for a number
// input the browser sanitises an invalid value to "" — a lone "-" never
// reaches the change handler as "-"; it arrives as "". The v1 handler
// mapped "" to 0 ("so the user can clear and retype"), so the minus was
// swallowed exactly as before and the digits then accumulated onto that
// 0: "-" -> 0, "1" -> "01" = 1, "0" -> 10, "0" -> 100. Validation then
// saw a perfectly positive 100 and passed — the validator was correct,
// it was never shown the negative. A handler that only ever sees the
// sanitised value cannot recover the minus, so the fix has to keep the
// RAW string: the page now uses text inputs (inputMode="decimal") that
// store the typed string verbatim, and the save path parses that string
// with parseFeeAmountInput() — where "-100" parses to -100 and "" parses
// to NaN (never 0) — and buildFeeStructurePayload() rejects it with a
// clear error before anything is posted. The server validator is
// unchanged: it still requires JSON numbers > 0, so a direct API call
// sending -100 still gets a 400.
//
// This shared validator is used by both halves: the page rejects the save
// with a clear message naming the offending class/category, and the route
// rejects the request with a 400 before any write. A fee amount must be a
// finite number greater than zero — never negative, never zero, never
// silently coerced.

export function isPositiveFeeAmount(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Parse a fee amount exactly as the user typed it. The page keeps the raw
 * input string in state (text input, inputMode="decimal") so a "-" is
 * never sanitised away by the browser before this runs.
 *
 * "-100" -> -100 (the validator then rejects it); "" / whitespace / "abc"
 * -> NaN (an empty or unparseable field is INVALID, never 0 — mapping it
 * to 0 is what let the digits of "-100" accumulate into a valid-looking
 * 100 in the v1 regression). A number passes through unchanged.
 */
export function parseFeeAmountInput(raw: unknown): number {
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return NaN;
  const trimmed = raw.trim();
  if (trimmed === "") return NaN;
  return Number(trimmed);
}

export interface RawClassFee {
  classGrade: string;
  amount: string;
}

export interface RawFeeCategory {
  name: string;
  feeType: string;
  amount: string;
  frequency: string;
}

/**
 * The page's save path, as a pure function so the regression is testable
 * without a browser: parse every raw typed amount, then run the shared
 * validator on the parsed numbers. Returns `{ error }` (a clear message
 * naming the offending class/category) when any amount is not a positive
 * number, otherwise the numeric payload that is safe to POST. Nothing is
 * coerced: a typed "-100" comes back as the error
 * "Class 1 fee must be greater than Rs 0.", never as a stored 100.
 */
export function buildFeeStructurePayload(input: {
  classFees?: RawClassFee[];
  categories?: RawFeeCategory[];
}):
  | { error: string }
  | {
      classFees: Array<{ classGrade: string; amount: number }>;
      categories: Array<{ name: string; feeType: string; amount: number; frequency: string }>;
    } {
  const classFees = (input.classFees ?? []).map((cf) => ({
    classGrade: cf.classGrade,
    amount: parseFeeAmountInput(cf.amount),
  }));
  const categories = (input.categories ?? []).map((cat) => ({
    name: cat.name,
    feeType: cat.feeType,
    amount: parseFeeAmountInput(cat.amount),
    frequency: cat.frequency,
  }));
  const error = validateFeeStructureAmounts({ classFees, categories });
  if (error) return { error };
  return { classFees, categories };
}

/**
 * #56 follow-up (live-verified 6 Dec 2026): save-time validation worked
 * (a typed "-100" was rejected at Save and never persisted), but the page
 * showed NO inline error and Save stayed enabled while the field was
 * invalid. This per-field validator is the inline half of the same rule —
 * it reuses parseFeeAmountInput + isPositiveFeeAmount, so the inline and
 * save-time messages can never drift apart. Returns the same message the
 * save path shows, or null when the value is a positive number.
 */
export function validateFeeAmountInput(
  raw: unknown,
  kind: "class" | "category",
  label: string
): string | null {
  if (isPositiveFeeAmount(parseFeeAmountInput(raw))) return null;
  return kind === "class"
    ? `${label} fee must be greater than Rs 0.`
    : `${label} amount must be greater than Rs 0.`;
}

/**
 * Validate the fee amounts in a fee-structure payload. Returns a clear,
 * human-readable error naming the first offending class/category, or null
 * when every amount is a positive number.
 */
export function validateFeeStructureAmounts(input: {
  classFees?: unknown;
  categories?: unknown;
}): string | null {
  const { classFees = [], categories = [] } = input;

  if (!Array.isArray(classFees)) {
    return "Class fees must be a list.";
  }
  for (const cf of classFees as Array<Record<string, unknown>>) {
    const label =
      typeof cf?.classGrade === "string" && cf.classGrade.trim().length > 0
        ? cf.classGrade
        : "Class fee";
    if (!isPositiveFeeAmount(cf?.amount)) {
      return `${label} fee must be greater than Rs 0.`;
    }
  }

  if (!Array.isArray(categories)) {
    return "Fee categories must be a list.";
  }
  for (const cat of categories as Array<Record<string, unknown>>) {
    const label =
      typeof cat?.name === "string" && cat.name.trim().length > 0
        ? cat.name
        : "Fee category";
    if (!isPositiveFeeAmount(cat?.amount)) {
      return `${label} amount must be greater than Rs 0.`;
    }
  }

  return null;
}
