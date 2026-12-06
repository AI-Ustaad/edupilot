const mockValidateFile = jest.fn();
const mockProcessDocument = jest.fn();

jest.mock("@/services/OCRService", () => ({
  OCRService: jest.fn().mockImplementation(() => ({
    validateFile: mockValidateFile,
    processDocument: mockProcessDocument,
  })),
}));

import { POST } from "@/app/api/v1/staff/ocr/route";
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
    ocr: jest.fn(),
  },
}));

function makeRequest(file: File | null) {
  const formData = new FormData();
  if (file) formData.append("file", file);
  return new Request("http://localhost/api/v1/staff/ocr", {
    method: "POST",
    body: formData,
  });
}

function imageFile() {
  // Minimal PNG magic bytes so the route treats it as an image.
  return new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    "slip.png",
    { type: "image/png" }
  );
}

const OCR_OK = {
  fields: {
    fullName: { value: "Ali Raza", confidence: 0.9, needsReview: false },
    fatherName: { value: "Ahmed Raza", confidence: 0.9, needsReview: false },
    cnic: { value: "35202-1234567-1", confidence: 0.9, needsReview: false },
    basicSalary: { value: "50000", confidence: 0.8, needsReview: false },
    grossPay: { value: "65000", confidence: 0.8, needsReview: false },
  },
  overallConfidence: 0.85,
  humanReviewRequired: false,
  providerUsed: "gemini",
  modelUsed: "gemini-3.8-flash",
  processingTimeMs: 120,
};

describe("Staff OCR API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "user123",
      tenantId: "tenant123",
      role: "admin",
    });
    (enforceAiQuota as jest.Mock).mockResolvedValue({ allowed: true });
    (recordAiTelemetry as jest.Mock).mockResolvedValue(undefined);
    mockValidateFile.mockReturnValue(null);
    mockProcessDocument.mockResolvedValue(OCR_OK);
  });

  it("returns 401 when not authenticated", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue(null);
    const res = await POST(makeRequest(imageFile()) as any, {} as any);
    expect(res.status).toBe(401);
  });

  it("returns 400 when no file is provided", async () => {
    const res = await POST(makeRequest(null) as any, {} as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("No file provided");
  });

  it("validates the file before reading it and returns 415 on rejection", async () => {
    mockValidateFile.mockReturnValue("Unsupported file type: text/plain (.txt).");
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const res = await POST(makeRequest(file) as any, {} as any);

    expect(res.status).toBe(415);
    const json = await res.json();
    expect(json.message).toMatch(/Unsupported file type/);
    expect(mockValidateFile).toHaveBeenCalledWith("text/plain", "notes.txt", 5);
    expect(mockProcessDocument).not.toHaveBeenCalled();
  });

  it("returns extracted fields with photo base64 and confidence meta", async () => {
    const res = await POST(makeRequest(imageFile()) as any, {} as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.fullName).toEqual({ value: "Ali Raza", confidence: 0.9, needsReview: false });
    expect(json.data.photoBase64).toMatch(/^data:image\/png;base64,/);
    expect(json.data.confidence).toBe(0.85);
    expect(json.data.needsReview).toBe(false);
    expect(json.meta.confidence).toBe(0.85);
    expect(json.meta.humanReviewRequired).toBe(false);
    expect(mockProcessDocument).toHaveBeenCalledWith(
      expect.any(Buffer),
      "image/png",
      "slip.png",
      "tenant123",
      "user123",
      "staff"
    );
  });

  it("surfaces the real provider cause instead of a generic 500", async () => {
    mockProcessDocument.mockRejectedValue(
      new OCRException("GEMINI_API_KEY is not configured")
    );
    const res = await POST(makeRequest(imageFile()) as any, {} as any);
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.message).toBe("GEMINI_API_KEY is not configured");
    expect(json.success).toBe(false);
  });

  it("returns a generic 500 only for unexpected errors", async () => {
    mockProcessDocument.mockRejectedValue(new Error("boom"));
    const res = await POST(makeRequest(imageFile()) as any, {} as any);
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.message).toBe("Staff OCR processing failed.");
  });
});
