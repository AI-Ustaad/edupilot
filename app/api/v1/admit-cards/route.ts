export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createErrorResponse } from "@/lib/api/response";
import { AdmitCardService } from "@/services/admit-card.service";
import type { TenantContext } from "@/types/api";

/**
 * GET /api/v1/admit-cards?studentId=…&examTerm=… — single-student admit card (PDF).
 * The bulk route (/admit-cards/bulk) is unchanged and deliberately NOT widened.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.exams.generate)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const examTerm = searchParams.get("examTerm");
        const schoolName = searchParams.get("schoolName") || undefined;

        if (!studentId || !examTerm) return createErrorResponse(400, "Missing studentId or examTerm");

        const service = new AdmitCardService();
        const pdfBuffer = await service.generateAdmitCard(tenantId, studentId, examTerm, schoolName);

        return new Response(pdfBuffer as BodyInit, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="admit_card_${studentId}.pdf"`,
          },
        });
      })
    )
  )
);
