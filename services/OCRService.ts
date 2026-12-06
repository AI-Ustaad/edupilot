// services/OCRService.ts
import { OCRResult, DocumentType } from "@/types/ocr";
import { AIGateway } from "@/lib/ai/gateway/AIGateway";
import { OCRException, AppError } from "@/errors/AppError";
import { AuditService } from "./AuditService";
import sharp from "sharp";
import type { IOCRService } from "@/interfaces/IOCRService";

function getFileExtension(fileName: string): string {
  return fileName.split(".").pop()?.toLowerCase() ?? "";
}

export class OCRService implements IOCRService {
  private gateway: AIGateway;
  private audit: AuditService;

  constructor(gateway?: AIGateway) {
    this.gateway = gateway ?? new AIGateway();
    this.audit = new AuditService();
  }

  private readonly ALLOWED_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "application/pdf",
  ]);

  private readonly ALLOWED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "pdf"]);

  private readonly MAX_IMAGE_DIMENSION = 2000;
  private readonly MAX_PDF_PAGES = 10;
  private readonly MAX_FILE_SIZE = 4_000_000;

  // OCR attempt budget: ONE long attempt instead of the provider default
  // of two 25 s attempts. The OCR client aborts at 55 s and the Vercel
  // route caps at 60 s, so under provider load ("high demand") two aborted
  // 25 s attempts burn the whole window before any answer comes back
  // (both OCRs failed this way on the evening of 6 Dec, after passing live
  // the same morning on the same model). A single 45 s attempt lets a
  // slow-but-successful call finish inside the 55 s client window; a fast
  // call still returns in seconds.
  private readonly OCR_TIMEOUT_MS = 45000;
  private readonly OCR_MAX_RETRIES = 1;

  // OCR model: the lite tier instead of the default gemini-3.8-flash. The
  // 45 s single attempt was not enough under load — the 3.8-flash vision
  // calls still took >45 s or came back "high demand" on the evening of
  // 6 Dec, while text calls (Copilot) answered in ≤30 s. gemini-3.5-flash-lite
  // is Stable/GA (21 Jul 2026, retirement Jul 2027 or later), Google's
  // throughput tier for latency-sensitive low-complexity tasks — exactly
  // field extraction from a document — it takes text + image + PDF, supports
  // structured output and thinking (default level minimal), and runs on the
  // same Gemini API with the same key, so no new credentials. Only the OCR
  // path switches; every other caller keeps the default model.
  private readonly OCR_MODEL = "gemini-3.5-flash-lite";

  validateFile(mimeType: string, fileName: string, size: number): string | null {
    const extension = getFileExtension(fileName);

    if (!this.ALLOWED_MIME_TYPES.has(mimeType) || !this.ALLOWED_EXTENSIONS.has(extension)) {
      return `Unsupported file type: ${mimeType} (.${extension}). Please upload PNG, JPG, WEBP, or PDF.`;
    }

    if (size > this.MAX_FILE_SIZE) {
      return "File is too large. Maximum size is 4MB.";
    }

    return null;
  }

  private async resizeImageIfNeeded(buffer: Buffer, mimeType: string): Promise<Buffer> {
    if (!mimeType.startsWith("image/")) return buffer;

    const metadata = await sharp(buffer).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;

    if (width <= this.MAX_IMAGE_DIMENSION && height <= this.MAX_IMAGE_DIMENSION) {
      return buffer;
    }

    return sharp(buffer)
      .resize({
        width: this.MAX_IMAGE_DIMENSION,
        height: this.MAX_IMAGE_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toBuffer();
  }

  private async getPdfPageCount(buffer: Buffer, mimeType: string): Promise<number> {
    if (mimeType !== "application/pdf") return 0;
    const pdfParse = (await import("pdf-parse")).default;
    const data = await pdfParse(buffer);
    return data.numpages;
  }

  async processDocument(
    buffer: Buffer,
    mimeType: string,
    fileName: string,
    tenantId: string,
    userId: string,
    documentType: DocumentType
  ): Promise<OCRResult> {
    const startTime = Date.now();

    try {
      // Validate file
      const validationError = this.validateFile(mimeType, fileName, buffer.length);
      if (validationError) {
        throw new OCRException(validationError);
      }

      // Resize oversized images
      let processedBuffer = buffer;
      processedBuffer = Buffer.from(await this.resizeImageIfNeeded(processedBuffer, mimeType));

      // Reject long PDFs
      const pdfPageCount = await this.getPdfPageCount(processedBuffer, mimeType);
      if (pdfPageCount > this.MAX_PDF_PAGES) {
        throw new OCRException(
          `PDF has ${pdfPageCount} pages. Maximum allowed is ${this.MAX_PDF_PAGES} pages.`
        );
      }

      // Delegate to AI Gateway — with the OCR attempt budget (one 45 s
      // attempt; see OCR_TIMEOUT_MS above) and the OCR lite model.
      const result = await this.gateway.processDocument(
        processedBuffer,
        mimeType,
        documentType,
        tenantId,
        userId,
        { timeoutMs: this.OCR_TIMEOUT_MS, maxRetries: this.OCR_MAX_RETRIES, model: this.OCR_MODEL }
      );

      const processingTimeMs = Date.now() - startTime;

      await this.audit.log({
        action: "ocr.processed",
        userId,
        tenantId,
        entityType: "ocr",
        metadata: {
          documentType,
          fileName,
          processingTimeMs,
          confidence: result.overallConfidence,
          needsReview: result.humanReviewRequired,
          provider: result.providerUsed,
          model: result.modelUsed,
          tokens: (result as any).tokens,
        },
      });

      return {
        ...result,
        processingTimeMs,
      };
    } catch (error) {
      // Preserve the real cause: a ProviderException (e.g. GEMINI_API_KEY
      // not configured, AI response invalid) must reach the caller with its
      // message instead of collapsing to a generic "OCR processing failed".
      throw new OCRException(
        error instanceof AppError ? error.message : "OCR processing failed",
        { mimeType, fileName, documentType }
      );
    }
  }
}
