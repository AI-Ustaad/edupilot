// __tests__/lib/validation/fee-structure.test.ts
// Fee-structure validation hole (live-verified 29 Nov 2026): on
// /fees/structure, setting the Class 1 fee to -1 and saving was ACCEPTED
// as Rs 1 with the success banner "Fee structure saved successfully!
// Active student fees updated." — and it mutated real fee data (the
// canonical Class 1 tuition briefly became Rs 1 before the verifier
// restored it to Rs 5,000).
//
// Root cause: the client handlers used `Number(val) || 0`, so typing "-1"
// keystroke by keystroke swallowed the "-" (NaN -> 0) and "1" then made
// "01" = 1; handleSave posted with no validation at all; and the server
// POST had no validation either — `Number(cf.amount) || 5000` stored any
// number sent (a pasted -1 would be stored as -1; a 0 class fee would be
// silently coerced to 5000).
//
// The fix: a shared validator used by both halves — the page rejects the
// save with a clear error naming the class/category, the route rejects
// with a 400 before any write — and the input handlers no longer swallow
// a "-" keystroke into 0.
import { readFileSync } from "fs";
import { join } from "path";
import {
  isPositiveFeeAmount,
  parseFeeAmountInput,
  buildFeeStructurePayload,
  validateFeeStructureAmounts,
  validateFeeAmountInput,
} from "@/lib/validation/fee-structure";

const read = (rel: string) =>
  readFileSync(join(process.cwd(), rel), "utf8");

const VALID = {
  classFees: [
    { classGrade: "Class 1", amount: 5000 },
    { classGrade: "Class 2", amount: 5000 },
  ],
  categories: [
    { name: "Monthly Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly" },
    { name: "Admission Fee", feeType: "Admission", amount: 10000, frequency: "One-Time" },
  ],
};

describe("isPositiveFeeAmount", () => {
  test("positive numbers pass", () => {
    expect(isPositiveFeeAmount(5000)).toBe(true);
    expect(isPositiveFeeAmount(1)).toBe(true);
    expect(isPositiveFeeAmount(0.5)).toBe(true);
  });

  test("zero and negatives are rejected", () => {
    expect(isPositiveFeeAmount(0)).toBe(false);
    expect(isPositiveFeeAmount(-1)).toBe(false);
    expect(isPositiveFeeAmount(-5000)).toBe(false);
  });

  test("non-finite and non-number values are rejected", () => {
    expect(isPositiveFeeAmount(NaN)).toBe(false);
    expect(isPositiveFeeAmount(Infinity)).toBe(false);
    expect(isPositiveFeeAmount(-Infinity)).toBe(false);
    expect(isPositiveFeeAmount("5000")).toBe(false);
    expect(isPositiveFeeAmount(null)).toBe(false);
    expect(isPositiveFeeAmount(undefined)).toBe(false);
    expect(isPositiveFeeAmount("")).toBe(false);
  });
});

describe("validateFeeStructureAmounts", () => {
  test("a valid structure passes", () => {
    expect(validateFeeStructureAmounts(VALID)).toBeNull();
    expect(validateFeeStructureAmounts({})).toBeNull();
    expect(validateFeeStructureAmounts({ classFees: [], categories: [] })).toBeNull();
  });

  test("the live defect: a -1 class fee is rejected and named", () => {
    expect(
      validateFeeStructureAmounts({
        ...VALID,
        classFees: [{ classGrade: "Class 1", amount: -1 }],
      })
    ).toBe("Class 1 fee must be greater than Rs 0.");
  });

  test("a zero class fee is rejected, not silently coerced to 5000", () => {
    expect(
      validateFeeStructureAmounts({
        ...VALID,
        classFees: [{ classGrade: "Class 2", amount: 0 }],
      })
    ).toBe("Class 2 fee must be greater than Rs 0.");
  });

  test("a negative or zero category amount is rejected and named", () => {
    expect(
      validateFeeStructureAmounts({
        ...VALID,
        categories: [{ name: "Transport Fee", amount: -500 }],
      })
    ).toBe("Transport Fee amount must be greater than Rs 0.");
    expect(
      validateFeeStructureAmounts({
        ...VALID,
        categories: [{ name: "Examination Fee", amount: 0 }],
      })
    ).toBe("Examination Fee amount must be greater than Rs 0.");
  });

  test("non-numeric amounts are rejected", () => {
    expect(
      validateFeeStructureAmounts({
        classFees: [{ classGrade: "Class 1", amount: "5000" }],
      })
    ).toBe("Class 1 fee must be greater than Rs 0.");
    expect(
      validateFeeStructureAmounts({
        classFees: [{ classGrade: "Class 1", amount: NaN }],
      })
    ).toBe("Class 1 fee must be greater than Rs 0.");
  });

  test("non-list payloads are rejected", () => {
    expect(validateFeeStructureAmounts({ classFees: "nope" })).toBe(
      "Class fees must be a list."
    );
    expect(validateFeeStructureAmounts({ categories: 42 })).toBe(
      "Fee categories must be a list."
    );
  });
});

describe("fee-structure validation is wired on both halves", () => {
  it("the page validates before posting — never posts a bad amount", () => {
    const source = read("app/(protected)/fees/structure/page.tsx");
    expect(source).toContain("buildFeeStructurePayload");
    // The old class-fee / category handlers used `const num =
    // Number(val) || 0`, which silently swallowed a "-" keystroke into 0,
    // so a typed "-1" landed as Rs 1. That exact handler line must be
    // gone. (The discount handler keeps its own 0–100 clamp — percentages
    // are not fee amounts.)
    expect(source).not.toContain("const num = Number(val) || 0;");
  });

  it("the route validates before writing and returns a 400", () => {
    const source = read("app/api/v1/fees/structure/route.ts");
    expect(source).toContain("validateFeeStructureAmounts");
    expect(source).toContain("createErrorResponse(400");
    // The old silent coercions must be gone: a 0 class fee became 5000,
    // a 0 category became 0, and a -1 was stored as-is.
    expect(source).not.toContain("Number(cf.amount) || 5000");
    expect(source).not.toContain("Number(cat.amount) || 0");
  });
});

describe("v2 REGRESSION (3 Dec 2026 audit): a typed -100 must be rejected, never stored as 100", () => {
  // The v1 fix kept `type="number"` inputs. For a number input the browser
  // sanitises a lone "-" to "" before the handler sees it, and the v1
  // handler mapped "" to 0 — so "-100" accumulated onto that 0 as
  // 1 -> 10 -> 100 and validation saw a valid positive 100. The fix keeps
  // the raw typed string and parses it only at save time.
  test("parseFeeAmountInput keeps the minus: '-100' parses to -100, never 100 or 0", () => {
    expect(parseFeeAmountInput("-100")).toBe(-100);
    expect(parseFeeAmountInput("-1")).toBe(-1);
    expect(parseFeeAmountInput("5000")).toBe(5000);
    expect(parseFeeAmountInput(5000)).toBe(5000);
  });

  test("parseFeeAmountInput never coerces an empty/unparseable field to 0", () => {
    expect(parseFeeAmountInput("")).toBeNaN();
    expect(parseFeeAmountInput("   ")).toBeNaN();
    expect(parseFeeAmountInput("abc")).toBeNaN();
    expect(parseFeeAmountInput(null)).toBeNaN();
    expect(parseFeeAmountInput(undefined)).toBeNaN();
  });

  test("the live defect, end to end through the save path: Class 1 '-100' is rejected with an honest error", () => {
    const result = buildFeeStructurePayload({
      classFees: [
        { classGrade: "Class 1", amount: "-100" },
        { classGrade: "Class 2", amount: "5000" },
      ],
      categories: [
        { name: "Monthly Tuition Fee", feeType: "Tuition", amount: "5000", frequency: "Monthly" },
      ],
    });
    expect(result).toEqual({ error: "Class 1 fee must be greater than Rs 0." });
  });

  test("a pasted '-100' category amount is rejected and named", () => {
    const result = buildFeeStructurePayload({
      classFees: [{ classGrade: "Class 1", amount: "5000" }],
      categories: [
        { name: "Transport Fee", feeType: "Transport", amount: "-100", frequency: "Monthly" },
      ],
    });
    expect(result).toEqual({ error: "Transport Fee amount must be greater than Rs 0." });
  });

  test("a cleared (empty) class fee is rejected, never coerced to 0 and then saved", () => {
    const result = buildFeeStructurePayload({
      classFees: [{ classGrade: "Class 1", amount: "" }],
      categories: [],
    });
    expect(result).toEqual({ error: "Class 1 fee must be greater than Rs 0." });
  });

  test("a zero class fee is rejected, not saved", () => {
    const result = buildFeeStructurePayload({
      classFees: [{ classGrade: "Class 1", amount: "0" }],
      categories: [],
    });
    expect(result).toEqual({ error: "Class 1 fee must be greater than Rs 0." });
  });

  test("valid typed amounts produce a numeric payload for the POST", () => {
    const result = buildFeeStructurePayload({
      classFees: [
        { classGrade: "Class 1", amount: "5000" },
        { classGrade: "Class 2", amount: " 6000 " },
      ],
      categories: [
        { name: "Monthly Tuition Fee", feeType: "Tuition", amount: "5000", frequency: "Monthly" },
      ],
    });
    expect(result).toEqual({
      classFees: [
        { classGrade: "Class 1", amount: 5000 },
        { classGrade: "Class 2", amount: 6000 },
      ],
      categories: [
        { name: "Monthly Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly" },
      ],
    });
  });

  it("the page keeps fee amounts as raw text inputs — a number input would sanitise '-' to '' again", () => {
    const source = read("app/(protected)/fees/structure/page.tsx");
    // Both fee-amount inputs (class fees + categories) are text inputs
    // with decimal keyboards; the only remaining type="number" input is
    // the discount percentage (min 0 / max 100 clamp), which is not a
    // fee amount. (Attribute lines are indented; the explanatory comment
    // also mentions inputMode, so count indented occurrences only.)
    expect((source.match(/^\s+inputMode="decimal"/gm) || []).length).toBe(2);
    expect(source).not.toContain("min={1}");
    expect(source).toContain("buildFeeStructurePayload");
    // The v1 handler that mapped "" to 0 must be gone.
    expect(source).not.toContain('if (val.trim() === "") return 0;');
    expect(source).not.toContain("parseFeeAmountInput(val, cf.amount)");
  });
});

describe("#56 follow-up (live-verified 6 Dec 2026): inline validation", () => {
  // Save-time validation already rejected "-100" at Save (the value was
  // never persisted), but the field showed NO inline error and Save
  // stayed enabled. The inline validator is the same rule, per field,
  // so the message the user sees while typing can never drift from the
  // message the save path shows.
  test("validateFeeAmountInput rejects a typed -100 with the save-path message", () => {
    expect(validateFeeAmountInput("-100", "class", "Class 1")).toBe(
      "Class 1 fee must be greater than Rs 0."
    );
    expect(validateFeeAmountInput("-100", "category", "Transport Fee")).toBe(
      "Transport Fee amount must be greater than Rs 0."
    );
  });

  test("validateFeeAmountInput rejects zero, empty and unparseable values", () => {
    expect(validateFeeAmountInput("0", "class", "Class 1")).toBe(
      "Class 1 fee must be greater than Rs 0."
    );
    expect(validateFeeAmountInput("", "class", "Class 1")).toBe(
      "Class 1 fee must be greater than Rs 0."
    );
    expect(validateFeeAmountInput("abc", "class", "Class 1")).toBe(
      "Class 1 fee must be greater than Rs 0."
    );
  });

  test("validateFeeAmountInput passes a positive amount (string or number)", () => {
    expect(validateFeeAmountInput("5000", "class", "Class 1")).toBeNull();
    expect(validateFeeAmountInput(5000, "class", "Class 1")).toBeNull();
    expect(validateFeeAmountInput("0.5", "category", "Transport Fee")).toBeNull();
  });

  it("the page shows the inline error and disables Save while a field is invalid", () => {
    const source = read("app/(protected)/fees/structure/page.tsx");
    expect(source).toContain("validateFeeAmountInput");
    expect(source).toContain("fieldErrors");
    // The error renders under the field and the input gets a red border.
    expect(source).toContain("text-red-600");
    expect(source).toContain("border-red-400");
    expect(source).toContain("aria-invalid");
    // Save is disabled while any field error exists — not only while
    // saving/loading.
    expect(source).toContain("disabled={saving || loading || hasFieldErrors}");
    // The save-time backstop is still there.
    expect(source).toContain("buildFeeStructurePayload");
  });
});
