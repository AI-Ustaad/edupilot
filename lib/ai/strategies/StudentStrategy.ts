// lib/ai/strategies/StudentStrategy.ts
import { DocumentStrategy } from "@/interfaces/IAIGateway";
import { DocumentType } from "@/types/ocr";
import { studentPrompt } from "@/lib/ai/prompts/student.prompt";

export class StudentStrategy implements DocumentStrategy {
  public readonly type: DocumentType = "student";

  buildPrompt(): string {
    return studentPrompt;
  }

  buildSystemInstruction(): string {
    return "You are a strict school admission data extraction system. Extract fields from admission forms accurately. Never make up data. If a field is not clearly visible, leave it as an empty string.";
  }

  validateResponse(data: any): boolean {
    if (!data || typeof data !== "object") return false;
    // At minimum, we expect some fields
    const hasData = Object.values(data).some((v) => v && String(v).trim().length > 0);
    return hasData;
  }

  calculateConfidence(data: any): number {
    const fields = [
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
    ];

    const filledFields = fields.filter((field) => data[field] && String(data[field]).trim().length > 0);
    const ratio = filledFields.length / fields.length;

    // Higher confidence if key fields (fullName) are present
    const hasKeyFields = !!(data.fullName && data.fullName.trim().length > 0);

    if (!hasKeyFields) return Math.min(ratio * 0.5, 0.3);
    return Math.min(0.3 + ratio * 0.7, 1.0);
  }

  normalize(data: any): any {
    const classGradeRaw = String(data.classGrade || "").trim();
    const classGrade = /^\d+$/.test(classGradeRaw) ? `Class ${classGradeRaw}` : classGradeRaw;

    const genderRaw = String(data.gender || "").trim();
    const gender = /^(male|female|other)$/i.test(genderRaw)
      ? genderRaw.charAt(0).toUpperCase() + genderRaw.slice(1).toLowerCase()
      : "";

    return {
      fullName: String(data.fullName || "").trim(),
      fatherName: String(data.fatherName || "").trim(),
      guardianName: String(data.guardianName || "").trim(),
      cnic: String(data.cnic || "").trim(),
      dob: String(data.dob || "").trim(),
      phone: String(data.phone || "").trim(),
      guardianPhone: String(data.guardianPhone || "").trim(),
      address: String(data.address || "").trim(),
      classGrade,
      rollNumber: String(data.rollNumber || "").replace(/\D/g, ""),
      monthlyFee: String(data.monthlyFee || "").replace(/[^0-9]/g, ""),
      gender,
      religion: String(data.religion || "").trim(),
    };
  }

  extractJson(text: string): any {
    const cleaned = text
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");

    if (firstBrace === -1 || lastBrace === -1) {
      throw new Error("No JSON found in response");
    }

    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }
}
