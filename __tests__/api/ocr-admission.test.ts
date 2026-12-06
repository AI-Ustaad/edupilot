const mockCreateWorker = jest.fn();
const mockPdfParse = jest.fn();
const mockMammothExtract = jest.fn();
const mockProcessDocument = jest.fn();

jest.mock("tesseract.js", () => ({ createWorker: mockCreateWorker }));
jest.mock("pdf-parse", () => ({ __esModule: true, default: mockPdfParse }));
jest.mock("mammoth", () => ({ extractRawText: mockMammothExtract }));
jest.mock("@/services/OCRService", () => ({
  OCRService: jest.fn().mockImplementation(() => ({
    processDocument: mockProcessDocument,
  })),
}));

import { POST } from "@/app/api/v1/students/ocr-admission/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { enforceAiQuota, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import { OCRException } from "@/errors/AppError";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/lib/ai/ai-quota-guard", () => ({
  enforceAiQuota: jest.fn(),
  createAiErrorResponse: jest.fn(),
  recordAiTelemetry: jest.fn(),
}));
jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn().mockReturnValue({
      doc: jest.fn().mockReturnValue({
        get: jest.fn().mockResolvedValue({ exists: true, data: () => ({ tenantId: "tenant123" }) }),
      }),
      add: jest.fn().mockResolvedValue({ id: "doc123" }),
    }),
  },
}));

jest.mock("@/lib/logger/logger", () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

const FABRICATED_VALUES = [
  "muhammad ali",
  "tariq ali",
  "35202-1234567-1",
  "03001234567",
  "2015-04-12",
  "main jhang road",
];

function makeRequest(file: File | null) {
  const formData = new FormData();
  if (file) formData.append("file", file);
  return new Request("http://localhost/api/v1/students/ocr-admission", {
    method: "POST",
    body: formData,
  });
}

function pngFile(content: string | Uint8Array, name = "form.png") {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return new File([bytes as any], name, { type: "image/png" });
}

function mockWorker(text: string, fail = false) {
  const recognize = fail
    ? jest.fn().mockRejectedValue(new Error("tesseract crashed"))
    : jest.fn().mockResolvedValue({ data: { text } });
  const terminate = jest.fn().mockResolvedValue(undefined);
  mockCreateWorker.mockResolvedValue({ recognize, terminate });
  return { recognize, terminate };
}

describe("OCR Admission API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "user123",
      tenantId: "tenant123",
      role: "admin",
    });
    (enforceAiQuota as jest.Mock).mockResolvedValue({ allowed: true });
    (recordAiTelemetry as jest.Mock).mockResolvedValue(undefined);
    // Default: Gemini unavailable, so the existing tests exercise the
    // Tesseract fallback path exactly as before.
    mockProcessDocument.mockRejectedValue(
      new OCRException("GEMINI_API_KEY is not configured")
    );
  });

  it("returns 401 when not authenticated", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue(null);
    const res = await POST(makeRequest(pngFile("x")) as any, {} as any);
    expect(res.status).toBe(401);
  });

  it("returns 400 when no file is provided", async () => {
    const res = await POST(makeRequest(null) as any, {} as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("No file provided");
  });

  it("returns 413 for files over 4MB without running OCR", async () => {
    const big = new File([new Uint8Array(4_000_001)], "big.png", { type: "image/png" });
    const res = await POST(makeRequest(big) as any, {} as any);
    expect(res.status).toBe(413);
    expect(mockCreateWorker).not.toHaveBeenCalled();
    expect(mockProcessDocument).not.toHaveBeenCalled();
  });

  it("returns 400 for unsupported file types", async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const res = await POST(makeRequest(file) as any, {} as any);
    expect(res.status).toBe(400);
  });

  describe("no fabricated PII", () => {
    it("returns 422 (never fake student data) when OCR reads no text", async () => {
      mockWorker("");
      const res = await POST(makeRequest(pngFile("blank")) as any, {} as any);
      const json = await res.json();
      const body = JSON.stringify(json).toLowerCase();

      expect(res.status).toBe(422);
      expect(json.data).toBe(null);
      FABRICATED_VALUES.forEach((value) => {
        expect(body).not.toContain(value);
      });
      expect(body).not.toContain("class 1");
      expect(body).not.toContain('"rollnumber":"104"');
    });

    it("returns 422 when Tesseract throws, and still terminates the worker", async () => {
      const { terminate } = mockWorker("", true);
      const res = await POST(makeRequest(pngFile("blank")) as any, {} as any);
      const json = await res.json();
      const body = JSON.stringify(json).toLowerCase();

      expect(res.status).toBe(422);
      expect(terminate).toHaveBeenCalledTimes(1);
      FABRICATED_VALUES.forEach((value) => {
        expect(body).not.toContain(value);
      });
    });

    it("returns empty strings (not placeholders) for fields the document lacks", async () => {
      mockWorker("Student Name: Ali Raza\nFather Name: Ahmed Raza");
      const res = await POST(makeRequest(pngFile("form")) as any, {} as any);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.data.fullName).toBe("Ali Raza");
      expect(json.data.fatherName).toBe("Ahmed Raza");
      // Nothing on the form for these — they must stay empty, not invented.
      expect(json.data.cnic).toBe("");
      expect(json.data.dob).toBe("");
      expect(json.data.phone).toBe("");
      expect(json.data.address).toBe("");
      expect(json.data.classGrade).toBe("");
      expect(json.data.rollNumber).toBe("");
      expect(json.data.monthlyFee).toBe("");
      expect(json.data.gender).toBe("");
      expect(json.data.religion).toBe("");
      expect(json.meta.fieldsFound).toBe(3); // fullName, fatherName, guardianName
      expect(json.data.photoBase64).toMatch(/^data:image\/png;base64,/);
    });
  });

  describe("genuine extraction", () => {
    it("extracts all labelled fields from image OCR text", async () => {
      const { terminate } = mockWorker(
        "Student Name: Sana Khan Father Name: Imran Khan " +
          "CNIC: 35202-7654321-1 DOB: 12/04/2015 Phone: 03009876543 " +
          "Address: 12 Main Street, Sahiwal Class: Class 5 Roll No: 23 " +
          "Monthly Fee: Rs. 7,500 Gender: Female Religion: Islam"
      );
      const res = await POST(makeRequest(pngFile("form")) as any, {} as any);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.fullName).toBe("Sana Khan");
      expect(json.data.fatherName).toBe("Imran Khan");
      expect(json.data.cnic).toBe("35202-7654321-1");
      expect(json.data.dob).toBe("12/04/2015");
      expect(json.data.phone).toBe("03009876543");
      expect(json.data.classGrade).toBe("Class 5");
      expect(json.data.rollNumber).toBe("23");
      expect(json.data.monthlyFee).toBe("7500");
      expect(json.data.gender).toBe("Female");
      expect(json.data.religion).toBe("Islam");
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it("extracts fields from a PDF via pdf-parse", async () => {
      mockPdfParse.mockResolvedValue({
        text: "Student Name: Bilal Ahmed\nCNIC: 35202-1111111-1",
        numpages: 1,
      });
      const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "form.pdf", {
        type: "application/pdf",
      });
      const res = await POST(makeRequest(file) as any, {} as any);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.fullName).toBe("Bilal Ahmed");
      expect(json.data.cnic).toBe("35202-1111111-1");
      expect(mockCreateWorker).not.toHaveBeenCalled();
    });

    it("returns 422 when pdf-parse fails and no text is recovered", async () => {
      mockPdfParse.mockRejectedValue(new Error("corrupt pdf"));
      const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "form.pdf", {
        type: "application/pdf",
      });
      const res = await POST(makeRequest(file) as any, {} as any);
      expect(res.status).toBe(422);
      const json = await res.json();
      expect(json.message).toMatch(/readable text/i);
    });
  });

  describe("Gemini primary path (#61)", () => {
    const GEMINI_OK = {
      fields: {
        fullName: { value: "Test Student OCR", confidence: 0.9, needsReview: false },
        fatherName: { value: "", confidence: 0, needsReview: false },
        guardianName: { value: "", confidence: 0, needsReview: false },
        cnic: { value: "", confidence: 0, needsReview: false },
        dob: { value: "", confidence: 0, needsReview: false },
        phone: { value: "", confidence: 0, needsReview: false },
        guardianPhone: { value: "", confidence: 0, needsReview: false },
        address: { value: "", confidence: 0, needsReview: false },
        classGrade: { value: "Class 6", confidence: 0.9, needsReview: false },
        rollNumber: { value: "77", confidence: 0.9, needsReview: false },
        monthlyFee: { value: "5000", confidence: 0.8, needsReview: false },
        gender: { value: "", confidence: 0, needsReview: false },
        religion: { value: "", confidence: 0, needsReview: false },
      },
      overallConfidence: 0.85,
      humanReviewRequired: false,
      providerUsed: "gemini",
      modelUsed: "gemini-3.8-flash",
      processingTimeMs: 120,
    };

    it("uses Gemini first and returns its fields without running Tesseract", async () => {
      mockProcessDocument.mockResolvedValue(GEMINI_OK);
      const res = await POST(makeRequest(pngFile("form")) as any, {} as any);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.data.fullName).toBe("Test Student OCR");
      expect(json.data.classGrade).toBe("Class 6");
      expect(json.data.rollNumber).toBe("77");
      expect(json.data.monthlyFee).toBe("5000");
      expect(json.data.fatherName).toBe("");
      expect(json.meta.fieldsFound).toBe(4);
      expect(json.data.photoBase64).toMatch(/^data:image\/png;base64,/);
      expect(mockCreateWorker).not.toHaveBeenCalled();
      expect(mockProcessDocument).toHaveBeenCalledWith(
        expect.any(Buffer),
        "image/png",
        "form.png",
        "tenant123",
        "user123",
        "student"
      );
    });

    it("falls back to Tesseract when Gemini fails", async () => {
      mockProcessDocument.mockRejectedValue(
        new OCRException("GEMINI_API_KEY is not configured")
      );
      mockWorker("Student Name: Sana Khan Father Name: Imran Khan");
      const res = await POST(makeRequest(pngFile("form")) as any, {} as any);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.fullName).toBe("Sana Khan");
      expect(json.data.fatherName).toBe("Imran Khan");
      expect(mockCreateWorker).toHaveBeenCalledTimes(1);
    });
  });
});
