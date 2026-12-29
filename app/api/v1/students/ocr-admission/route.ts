export const runtime = "nodejs";
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { createWorker } from "tesseract.js";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { enforceAiQuota, createAiErrorResponse, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import { OCRService } from "@/services/OCRService";
import type { TenantContext } from "@/types/api";

// Keep uploads below the Vercel serverless body cap (4.5 MB) — same limit as
// OCRService.MAX_FILE_SIZE, so an oversized file fails fast with a clear
// message instead of a platform 413.
const MAX_FILE_SIZE = 4_000_000;

function bufferToBase64(buffer: Buffer, mimeType = "image/jpeg"): string {
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

function getFileType(buffer: Buffer, mimeType?: string, fileName?: string): "image" | "pdf" | "docx" | "unknown" {
  if (mimeType?.startsWith("image/") || mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/jpg" || mimeType === "image/webp") return "image";
  if (fileName && /\.(png|jpe?g|webp|bmp|gif)$/i.test(fileName)) return "image";
  if (mimeType === "application/pdf" || (fileName && /\.pdf$/i.test(fileName))) return "pdf";
  if (buffer.length >= 4 && buffer.slice(0, 4).toString() === "%PDF") return "pdf";
  if (buffer.length >= 4 && buffer.slice(0, 4).toString() === "PK\x03\x04") return "docx";
  if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xD8) return "image";
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) return "image";
  return "unknown";
}

function getImageMime(buffer: Buffer, mimeType?: string): string {
  if (mimeType && mimeType.startsWith("image/")) return mimeType;
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) return "image/png";
  if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xD8) return "image/jpeg";
  return "image/jpeg";
}

// NEVER return fabricated placeholder values here. Every field defaults to
// "" when the document does not contain it: a failed or blank upload must
// surface as an extraction failure (422), never as a complete fake student
// ("Muhammad Ali" / CNIC 35202-1234567-1 / 03001234567) that could be
// admitted in one click. The client shows empty fields for the user to fill.
//
// Values are cut at the next field label: the old greedy `([A-Za-z\s]+)`
// captures swallowed every following label ("Class 5 Roll No 23 Monthly
// Fee Rs" as one class value), so extraction is label-aware. Multi-word
// labels end a value anywhere; single-word labels only count when followed
// by ":" — otherwise a value that itself starts with the label word
// ("Class: Class 5") gets cut to "".
const NEXT_LABEL =
  /(Student Name|Full Name|Father's Name|Father Name|Guardian Name|Guardian Phone|Emergency Contact|Date of Birth|Residential Address|Roll No\.?|Roll Number|Monthly Fee|Tuition Fee|Previous School|(?:CNIC|B-?Form|DOB|Phone|Mobile|Contact|Address|Class|Grade|Fee|Gender|Sex|Religion|Guardian|Father|Name|Medical)\s*:)/i;

function labelledValue(text: string, label: RegExp): string {
  const m = text.match(label);
  if (!m || m.index === undefined) return "";
  const rest = text.slice(m.index + m[0].length);
  const next = rest.match(NEXT_LABEL);
  const raw = (next && next.index !== undefined ? rest.slice(0, next.index) : rest).trim();
  return raw.replace(/^[:\s\-]+/, "").replace(/[:\s]+$/, "").trim();
}

function extractStudentFields(text: string) {
  const n = text.replace(/\s+/g, " ");
  const fatherName = labelledValue(n, /(?:Father's Name|Father Name|Father)[:\s]*/i);
  const guardianName = labelledValue(n, /(?:Guardian Name|Guardian)[:\s]*/i) || fatherName;
  const feeSegment = labelledValue(n, /(?:Monthly Fee|Tuition Fee|\bFee\b)[:\s]*/i);
  const rawFee = feeSegment.match(/([0-9][0-9,]*)/)?.[1]?.replace(/,/g, "") || "";
  const guardianPhoneSegment = labelledValue(n, /(?:Guardian Phone|Emergency Contact|Contact)[:\s]*/i);
  const guardianPhoneFromLabel = guardianPhoneSegment.match(/\b(03[0-9]{9})\b/)?.[1] || "";

  let classGrade = labelledValue(n, /(?:\bClass\b|\bGrade\b)[:\s]*/i);
  if (/^\d+$/.test(classGrade)) classGrade = `Class ${classGrade}`;

  const genderValue = labelledValue(n, /(?:Gender|Sex)[:\s]*/i);
  const gender = /^(Male|Female|Other)\b/i.test(genderValue) ? genderValue.split(/\s+/)[0] : "";

  return {
    fullName: labelledValue(n, /(?:Student Name|Full Name|Name)[:\s]*/i),
    fatherName,
    guardianName,
    cnic: n.match(/\b([0-9]{5}-[0-9]{7}-[0-9]|[0-9]{13})\b/)?.[1] || "",
    dob: n.match(/(?:DOB|Date of Birth)[:\s]*([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4})/i)?.[1] || "",
    phone: n.match(/\b(03[0-9]{9})\b/)?.[1] || "",
    guardianPhone: guardianPhoneFromLabel || n.match(/\b(03[0-9]{9})\b/)?.[1] || "",
    address: labelledValue(n, /(?:Residential Address|Address)[:\s]*/i),
    classGrade,
    rollNumber: n.match(/(?:Roll No|Roll Number)[:\s]*([0-9]+)/i)?.[1] || "",
    monthlyFee: rawFee,
    gender,
    religion: labelledValue(n, /(?:Religion)[:\s]*/i),
  };
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission([PERMISSIONS.students.create, PERMISSIONS.admissions.create, "admissions" as any])(async (req: Request, { tenantId, user }: TenantContext) => {
        // AI Quota & Burst Rate Limit Guard
        const quotaCheck = await enforceAiQuota(user, "ocr-admission");
        if (!quotaCheck.allowed) {
          return createAiErrorResponse(quotaCheck);
        }

        const formData = await req.formData();
        const file = formData.get("file") as File;
        if (!file) return createErrorResponse(400, "No file provided");

        // Fail fast on oversized uploads before reading the bytes into memory.
        if (file.size > MAX_FILE_SIZE) {
          return createErrorResponse(413, "File is too large. Maximum size is 4MB.");
        }

        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);
        const fileType = getFileType(buffer, file.type, file.name);

        if (fileType === "unknown") {
          return createErrorResponse(400, "Unsupported file type. Please upload a PNG, JPEG, WEBP or PDF file.");
        }

        let extractedText = "";
        let photoBase64: string | null = null;
        const startTime = Date.now();

        // Primary path: Gemini vision via OCRService (responds in seconds).
        // Tesseract's in-function cold start routinely exceeds the client's
        // 55 s abort, so Gemini goes first. Any Gemini failure (no key,
        // validation, provider error) falls through to the Tesseract /
        // pdf / docx path below — the user still gets an extraction.
        let extractedData: ReturnType<typeof extractStudentFields> | null = null;
        let fieldsFound = 0;
        try {
          const ocrService = new OCRService();
          const ocrMime =
            fileType === "pdf"
              ? "application/pdf"
              : fileType === "image"
                ? getImageMime(buffer, file.type)
                : file.type;
          const result = await ocrService.processDocument(
            buffer,
            ocrMime,
            file.name,
            tenantId,
            user.uid,
            "student"
          );
          const flat: Record<string, string> = {};
          for (const [key, field] of Object.entries(result.fields || {})) {
            flat[key] = String((field as any)?.value ?? "");
          }
          // Spread over the empty-fields shape so the response always
          // carries exactly the same keys as the Tesseract path.
          extractedData = { ...extractStudentFields(""), ...flat } as ReturnType<
            typeof extractStudentFields
          >;
          fieldsFound = Object.values(extractedData).filter(
            (v) => typeof v === "string" && v.trim().length > 0
          ).length;
          if (fileType === "image") {
            photoBase64 = bufferToBase64(buffer, getImageMime(buffer, file.type));
          }
        } catch {
          extractedData = null; // fall through to Tesseract below
        }

        try {
          if (!extractedData) {
          if (fileType === "image") {
            // The worker is always terminated (finally) — the old 4s timeout
            // race abandoned the worker mid-recognition and then returned
            // fabricated data for the empty result.
            let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
            try {
              // Audit 29 Dec 2026: Gemini may burn 45s before falling
              // through; unbounded Tesseract then blew the client 55s
              // abort / Vercel 60s cap. Bound total OCR to ~50s.
              const remainingMs = 50_000 - (Date.now() - startTime);
              if (remainingMs < 5_000) throw new Error("ocr_deadline");
              worker = await createWorker("eng");
              const { data } = await Promise.race([
                worker.recognize(buffer),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error("ocr_deadline")), remainingMs)
                ),
              ]);
              extractedText = data.text;
            } catch {
              // Recognition failure means no text — fall through to the
              // honest 422 below, never to fabricated data or a bare 500.
              extractedText = "";
            } finally {
              if (worker) {
                try {
                  await worker.terminate();
                } catch {
                  // Termination is best-effort; extraction result stands.
                }
              }
            }
            const mime = getImageMime(buffer, file.type);
            photoBase64 = bufferToBase64(buffer, mime);
          } else if (fileType === "pdf") {
            try {
              const pdfParse = (await import("pdf-parse")).default;
              const data = await pdfParse(buffer);
              extractedText = data.text;
            } catch {
              extractedText = "";
            }
          } else if (fileType === "docx") {
            try {
              const mammoth = await import("mammoth");
              const result = await mammoth.extractRawText({ buffer });
              extractedText = result.value;
            } catch {
              extractedText = "";
            }
          }
          }

          // Honest failure: no readable text means no extraction — never
          // answer success with made-up student details.
          if (!extractedData) {
            if (!extractedText.trim()) {
              await recordAiTelemetry({
                tenantId,
                userId: user.uid,
                featureKey: "ocr-admission",
                latencyMs: Date.now() - startTime,
                success: false,
                error: "no_text_extracted",
              });
              return createErrorResponse(
                422,
                "Could not extract any readable text from the document. Please upload a clearer image or PDF."
              );
            }

            extractedData = extractStudentFields(extractedText);
            fieldsFound = Object.values(extractedData).filter(
              (v) => typeof v === "string" && v.trim().length > 0
            ).length;
          }
          if (photoBase64) (extractedData as any).photoBase64 = photoBase64;

          await recordAiTelemetry({
            tenantId,
            userId: user.uid,
            featureKey: "ocr-admission",
            latencyMs: Date.now() - startTime,
            success: true,
          });

          return createSuccessResponse(extractedData, {
            meta: { fieldsFound, textLength: extractedText.length },
          });
        } catch (err: any) {
          await recordAiTelemetry({
            tenantId,
            userId: user.uid,
            featureKey: "ocr-admission",
            latencyMs: Date.now() - startTime,
            success: false,
            error: err.message,
          });

          return createErrorResponse(500, "OCR document processing failed.");
        }
      })
    )
  )
);
