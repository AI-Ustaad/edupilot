export const runtime = "nodejs";
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { createWorker } from "tesseract.js";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AuditService } from "@/services/AuditService";
import { logger } from "@/lib/logger/logger";
import { enforceAiQuota, createAiErrorResponse, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import type { TenantContext } from "@/types/api";

// Same 4MB cap as OCRService, below the Vercel serverless body limit.
const MAX_FILE_SIZE = 4_000_000;

function base64ToBuffer(base64: string): Buffer {
  const base64Data = base64.includes(",") ? base64.split(",")[1] : base64;
  return Buffer.from(base64Data, "base64");
}

function extractSalaryFields(text: string) {
  const normalized = text.replace(/\s+/g, " ");
  return {
    fullName: normalized.match(/(?:Name|Employee Name)[:\s]*([A-Za-z\s\.]+)/i)?.[1]?.trim() || "",
    fatherName: normalized.match(/(?:Father|Husband)[:\s]*([A-Za-z\s\.]+)/i)?.[1]?.trim() || "",
    cnic: normalized.match(/\b([0-9]{5}-[0-9]{7}-[0-9]|[0-9]{13})\b/)?.[1] || "",
    phone: normalized.match(/\b(03[0-9]{9})\b/)?.[1] || "",
    personnelNo: normalized.match(/(?:Emp ID|Personnel No)[:\s]*([A-Za-z0-9\-]+)/i)?.[1] || "",
    designation: normalized.match(/(?:Designation|Post)[:\s]*([A-Za-z\s]+)/i)?.[1]?.trim() || "",
    bps: normalized.match(/(?:BPS|Scale)[:\s]*([0-9]+)/i)?.[1] || "",
    doj: normalized.match(/(?:Joining Date|DOJ)[:\s]*([0-9\/\-]+)/i)?.[1] || "",
    bankName: normalized.match(/(?:Bank)[:\s]*([A-Za-z\s]+)/i)?.[1]?.trim() || "",
    accountNo: normalized.match(/(?:Account No|A\/C)[:\s]*([0-9\-]+)/i)?.[1] || "",
    allowances: [],
    deductions: [],
  };
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId, user }: TenantContext) => {
      // AI Quota & Burst Rate Limit Guard
      const quotaCheck = await enforceAiQuota(user, "ocr-salary-slip");
      if (!quotaCheck.allowed) {
        return createAiErrorResponse(quotaCheck);
      }

      const { image, documentType } = await req.json().catch(() => ({}));
      if (!image) return createErrorResponse(400, "No file");
      if (documentType !== "salary_slip") return createErrorResponse(400, "Unsupported type");

      const buffer = base64ToBuffer(image);
      if (buffer.length === 0) return createErrorResponse(400, "Invalid image data");
      if (buffer.length > MAX_FILE_SIZE) {
        return createErrorResponse(413, "File is too large. Maximum size is 4MB.");
      }
      const audit = new AuditService();
      const startTime = Date.now();

      const isPdf = buffer.slice(0, 4).toString() === "%PDF";
      if (isPdf) {
        return createErrorResponse(422, "PDF OCR extraction is not supported");
      }

      let extractedText = "";
      try {
        // Always terminate the worker — the old code leaked it whenever
        // recognize() threw.
        const worker = await createWorker("eng");
        try {
          const { data } = await worker.recognize(buffer);
          extractedText = data.text;
        } finally {
          try {
            await worker.terminate();
          } catch {
            // Termination is best-effort.
          }
        }

        const extractedData = extractSalaryFields(extractedText);
        const processingTimeMs = Date.now() - startTime;

        logger.info("[OCR] Document processed", {
          metadata: { tenantId, userId: user.uid, documentType, processingTimeMs },
        });

        await audit.log({
          action: "ocr.extracted",
          userId: user.uid,
          tenantId,
          entityId: user.uid,
          entityType: "ocr",
          metadata: { documentType, provider: "tesseract", processingTimeMs },
        });

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: "ocr-salary-slip",
          latencyMs: processingTimeMs,
          success: true,
          provider: "tesseract",
          model: "eng",
        });

        return createSuccessResponse(extractedData);
      } catch (err: any) {
        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: "ocr-salary-slip",
          latencyMs: Date.now() - startTime,
          success: false,
          error: err.message,
          provider: "tesseract",
          model: "eng",
        });

        return createErrorResponse(500, "OCR document processing failed.");
      }
    })
  )
);
