// T2 regression tests: lib/utils/academic-year.ts — pure derivation/normalisation.
// Pakistani session starts in April: Apr 2026–Mar 2027 ⇒ "2026-2027".
import { deriveAcademicYearName, normalizeAcademicYearName } from "@/lib/utils/academic-year";

describe("deriveAcademicYearName", () => {
  it("31 Mar 2026 is still the 2025-2026 session", () => {
    expect(deriveAcademicYearName(new Date(2026, 2, 31))).toBe("2025-2026");
  });

  it("1 Apr 2026 starts the 2026-2027 session", () => {
    expect(deriveAcademicYearName(new Date(2026, 3, 1))).toBe("2026-2027");
  });

  it("31 Dec 2026 is 2026-2027", () => {
    expect(deriveAcademicYearName(new Date(2026, 11, 31))).toBe("2026-2027");
  });

  it("1 Jan 2027 is still 2026-2027", () => {
    expect(deriveAcademicYearName(new Date(2027, 0, 1))).toBe("2026-2027");
  });

  it("31 Mar 2027 is still 2026-2027", () => {
    expect(deriveAcademicYearName(new Date(2027, 2, 31))).toBe("2026-2027");
  });

  it("1 Apr 2027 starts the 2027-2028 session", () => {
    expect(deriveAcademicYearName(new Date(2027, 3, 1))).toBe("2027-2028");
  });

  it("output is always YYYY-YYYY", () => {
    for (const d of [new Date(2026, 0, 15), new Date(2026, 5, 15), new Date(2030, 8, 1)]) {
      expect(deriveAcademicYearName(d)).toMatch(/^\d{4}-\d{4}$/);
    }
  });

  it("honours a custom startMonth (January start)", () => {
    expect(deriveAcademicYearName(new Date(2027, 0, 1), 1)).toBe("2027-2028");
    expect(deriveAcademicYearName(new Date(2026, 11, 31), 1)).toBe("2026-2027");
  });
});

describe("normalizeAcademicYearName", () => {
  it.each([
    ["2026", "2026-2027"],
    ["2026-27", "2026-2027"],
    ["2026-2027", "2026-2027"],
    ["2026/2027", "2026-2027"],
    [" 2026-2027 ", "2026-2027"],
    ["2025-2026", "2025-2026"],
  ])("accepts %p → %p", (input, expected) => {
    expect(normalizeAcademicYearName(input)).toBe(expected);
  });

  it.each([[""], ["abc"], ["2026-2028"], ["2026-2026"], ["26-27"], ["2026-27-28"], ["2026 - 2027x"], [null as unknown as string], [undefined as unknown as string]])(
    "rejects garbage %p",
    (input) => {
      expect(normalizeAcademicYearName(input)).toBeNull();
    }
  );
});
