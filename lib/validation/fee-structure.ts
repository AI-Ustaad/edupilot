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
// This shared validator is used by both halves: the page rejects the save
// with a clear message naming the offending class/category, and the route
// rejects the request with a 400 before any write. A fee amount must be a
// finite number greater than zero — never negative, never zero, never
// silently coerced.

export function isPositiveFeeAmount(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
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
