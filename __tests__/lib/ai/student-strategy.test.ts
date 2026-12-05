/**
 * #61 — StudentStrategy (Gemini OCR for admission forms).
 *
 * The student OCR route used to run Tesseract.js in-function; its cold
 * start routinely exceeds the client's 55 s abort. The route now tries
 * Gemini first via OCRService + this strategy and falls back to Tesseract.
 * These tests pin the strategy contract: prompt, validation, confidence,
 * normalisation (same field shape as the Tesseract label parser) and JSON
 * extraction.
 */
import { StudentStrategy } from "@/lib/ai/strategies/StudentStrategy";

describe("StudentStrategy", () => {
  const strategy = new StudentStrategy();

  test("registers as the student document type", () => {
    expect(strategy.type).toBe("student");
  });

  test("prompt asks for all admission fields as a single JSON object", () => {
    const prompt = strategy.buildPrompt();
    for (const field of [
      "fullName",
      "fatherName",
      "guardianName",
      "cnic",
      "dob",
      "phone",
      "guardianPhone",
      "address",
      "classGrade",
      "rollNumber",
      "monthlyFee",
      "gender",
      "religion",
    ]) {
      expect(prompt).toContain(field);
    }
    expect(prompt).toMatch(/only json/i);
  });

  test("system instruction forbids making up data", () => {
    expect(strategy.buildSystemInstruction()).toMatch(/never make up data/i);
  });

  test("validateResponse needs at least one non-empty field", () => {
    expect(strategy.validateResponse(null)).toBe(false);
    expect(strategy.validateResponse({})).toBe(false);
    expect(strategy.validateResponse({ fullName: "", cnic: "" })).toBe(false);
    expect(strategy.validateResponse({ fullName: "Test Student OCR" })).toBe(true);
  });

  test("normalize trims, formats classGrade, strips fee formatting, gates gender", () => {
    const out = strategy.normalize({
      fullName: "  Test Student OCR ",
      fatherName: "",
      guardianName: "",
      cnic: "35202-1234567-1",
      dob: "12/04/2015",
      phone: "03009876543",
      guardianPhone: "",
      address: " 12 Main Street, Sahiwal ",
      classGrade: "6",
      rollNumber: "77",
      monthlyFee: "Rs. 7,500",
      gender: "female",
      religion: "Islam",
    });
    expect(out.fullName).toBe("Test Student OCR");
    expect(out.classGrade).toBe("Class 6");
    expect(out.rollNumber).toBe("77");
    expect(out.monthlyFee).toBe("7500");
    expect(out.gender).toBe("Female");
    expect(out.address).toBe("12 Main Street, Sahiwal");
    expect(out.fatherName).toBe("");
  });

  test("normalize keeps an already-formatted classGrade and drops unknown gender", () => {
    const out = strategy.normalize({
      fullName: "Sana Khan",
      classGrade: "Class 5",
      monthlyFee: "5000",
      gender: "Unknown",
      rollNumber: "Roll 23",
    });
    expect(out.classGrade).toBe("Class 5");
    expect(out.gender).toBe("");
    expect(out.monthlyFee).toBe("5000");
    expect(out.rollNumber).toBe("23");
  });

  test("calculateConfidence is high with a full record, low without a name", () => {
    const full = strategy.normalize({
      fullName: "Test Student OCR",
      fatherName: "Imran Khan",
      guardianName: "Imran Khan",
      cnic: "35202-1234567-1",
      dob: "12/04/2015",
      phone: "03009876543",
      guardianPhone: "03009876543",
      address: "12 Main Street",
      classGrade: "Class 6",
      rollNumber: "77",
      monthlyFee: "5000",
      gender: "Male",
      religion: "Islam",
    });
    expect(strategy.calculateConfidence(full)).toBeGreaterThan(0.9);

    const nameOnly = strategy.normalize({ fullName: "Test Student OCR" });
    expect(strategy.calculateConfidence(nameOnly)).toBeGreaterThan(0.3);
    expect(strategy.calculateConfidence(nameOnly)).toBeLessThan(0.6);

    const noName = strategy.normalize({ cnic: "35202-1234567-1" });
    expect(strategy.calculateConfidence(noName)).toBeLessThanOrEqual(0.3);
  });

  test("extractJson parses plain JSON and strips code fences", () => {
    expect(strategy.extractJson('{"fullName": "Ali Raza"}')).toEqual({
      fullName: "Ali Raza",
    });
    expect(
      strategy.extractJson('```json\n{"fullName": "Ali Raza"}\n```')
    ).toEqual({ fullName: "Ali Raza" });
    expect(() => strategy.extractJson("no json here")).toThrow(/no json/i);
  });
});
