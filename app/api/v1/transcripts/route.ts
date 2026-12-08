export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { TranscriptService } from "@/services/transcript.service";
import type { TenantContext } from "@/types/api";

/**
 * GET /api/v1/transcripts?studentId=…&term=…&format=json|pdf
 * Admin/teacher read of a student's transcript (READ-ONLY — never re-seeds marks).
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transcripts.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const term = searchParams.get("term") || undefined;
        const format = (searchParams.get("format") || "json").toLowerCase();
        const schoolName = searchParams.get("schoolName") || undefined;

        if (!studentId) return createErrorResponse(400, "Missing studentId");
        if (format !== "json" && format !== "pdf") return createErrorResponse(400, "format must be json or pdf");

        const service = new TranscriptService();
        if (format === "pdf") {
          const pdfBuffer = await service.getTranscriptPdf(tenantId, studentId, term, schoolName);
          return new Response(pdfBuffer as BodyInit, {
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `inline; filename="transcript_${studentId}.pdf"`,
            },
          });
        }

        const transcript = await service.getTranscript(tenantId, studentId, term);
        return createSuccessResponse(transcript);
      })
    )
  )
);
