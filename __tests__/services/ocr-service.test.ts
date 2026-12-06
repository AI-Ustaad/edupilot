const mockGatewayProcess = jest.fn();
const mockAuditLog = jest.fn();

jest.mock("@/lib/ai/gateway/AIGateway", () => ({
  AIGateway: jest.fn().mockImplementation(() => ({
    processDocument: mockGatewayProcess,
  })),
}));
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn().mockImplementation(() => ({
    log: mockAuditLog,
  })),
}));
jest.mock("sharp", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    metadata: jest.fn().mockResolvedValue({ width: 100, height: 100 }),
  })),
}));

import { OCRService } from "@/services/OCRService";
import { ProviderException } from "@/errors/AppError";

const GATEWAY_OK = {
  fields: {
    fullName: { value: "Ali Raza", confidence: 0.9, needsReview: false },
  },
  overallConfidence: 0.9,
  humanReviewRequired: false,
  providerUsed: "gemini",
  modelUsed: "gemini-3.8-flash",
};

describe("OCRService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuditLog.mockResolvedValue(undefined);
    mockGatewayProcess.mockResolvedValue(GATEWAY_OK);
  });

  it("returns the gateway result with processing time and audits it", async () => {
    const service = new OCRService();
    const buffer = Buffer.from("fake-image-bytes");
    const result = await service.processDocument(
      buffer,
      "image/png",
      "slip.png",
      "tenant123",
      "user123",
      "staff"
    );

    expect(result.fields.fullName.value).toBe("Ali Raza");
    expect(result.overallConfidence).toBe(0.9);
    expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ocr.processed", userId: "user123" })
    );
  });

  it("passes a single 45 s attempt budget and the lite model to the gateway (OCR timeout fix)", async () => {
    const service = new OCRService();
    await service.processDocument(
      Buffer.from("fake-image-bytes"),
      "image/png",
      "slip.png",
      "tenant123",
      "user123",
      "staff"
    );

    // One long attempt, not the provider default of two 25 s attempts: the
    // OCR client aborts at 55 s and the route caps at 60 s, so two aborted
    // attempts burn the whole window under provider load. And the lite
    // model, not the default — the 3.8-flash vision calls still took >45 s
    // or came back "high demand" on the evening of 6 Dec.
    expect(mockGatewayProcess).toHaveBeenCalledWith(
      expect.any(Buffer),
      "image/png",
      "staff",
      "tenant123",
      "user123",
      { timeoutMs: 45000, maxRetries: 1, model: "gemini-3.5-flash-lite" }
    );
  });

  it("preserves a provider error message instead of collapsing it", async () => {
    mockGatewayProcess.mockRejectedValue(
      new ProviderException("GEMINI_API_KEY is not configured")
    );
    const service = new OCRService();

    await expect(
      service.processDocument(
        Buffer.from("fake-image-bytes"),
        "image/png",
        "slip.png",
        "tenant123",
        "user123",
        "staff"
      )
    ).rejects.toThrow("GEMINI_API_KEY is not configured");
  });

  it("rejects oversized files with a clear validation message", async () => {
    const service = new OCRService();
    const big = Buffer.alloc(4_000_001);

    await expect(
      service.processDocument(big, "image/png", "big.png", "tenant123", "user123", "staff")
    ).rejects.toThrow(/too large/i);
    expect(mockGatewayProcess).not.toHaveBeenCalled();
  });

  it("rejects unsupported file types before calling the provider", async () => {
    const service = new OCRService();

    await expect(
      service.processDocument(
        Buffer.from("x"),
        "text/plain",
        "notes.txt",
        "tenant123",
        "user123",
        "staff"
      )
    ).rejects.toThrow(/Unsupported file type/);
    expect(mockGatewayProcess).not.toHaveBeenCalled();
  });
});
