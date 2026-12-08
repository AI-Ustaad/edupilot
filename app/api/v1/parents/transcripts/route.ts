export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { TranscriptService } from "@/services/transcript.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

/**
 * GET /api/v1/parents/transcripts?studentId=…&term=…&format=json|pdf
 * Parent read of their own children's transcripts. A studentId that is
 * not the parent's own child returns 403; without studentId all linked
 * children are returned. format=pdf (single child only) downloads the PDF.
 * READ-ONLY — never re-seeds marks.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId") ?? undefined;
        const term = searchParams.get("term") || undefined;
        const format = (searchParams.get("format") || "json").toLowerCase();

        const parentService = new ParentsService();
        if (studentId) {
          const isParent = await parentService.isParentOf(user.uid, studentId, tenantId);
          if (!isParent) return createErrorResponse(403, "Access denied");
        }

        const transcriptService = new TranscriptService();

        if (format === "pdf") {
          if (!studentId) return createErrorResponse(400, "format=pdf requires studentId");
          const pdfBuffer = await transcriptService.getTranscriptPdf(tenantId, studentId, term);
          return new Response(pdfBuffer as BodyInit, {
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `inline; filename="transcript_${studentId}.pdf"`,
            },
          });
        }
        if (format !== "json") return createErrorResponse(400, "format must be json or pdf");
        const childIds = studentId ? [studentId] : await parentService.getChildIds(user.uid, tenantId);

        const transcripts = await Promise.all(
          childIds.map(async (childId) => {
            try {
              return await transcriptService.getTranscript(tenantId, childId, term);
            } catch {
              return null;
            }
          })
        );

        return createSuccessResponse(transcripts.filter(Boolean));
      })
    )
  )
);
