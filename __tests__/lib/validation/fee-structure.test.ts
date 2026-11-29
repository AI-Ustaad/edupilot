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
  validateFeeStructureAmounts,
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
    expect(source).toContain("validateFeeStructureAmounts");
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
