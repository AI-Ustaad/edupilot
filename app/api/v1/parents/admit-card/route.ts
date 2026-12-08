export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { AdmitCardService } from "@/services/admit-card.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

/**
 * GET /api/v1/parents/admit-card?studentId=…&examTerm=…
 * Parent download of their own child's admit card (PDF). Other children → 403.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const examTerm = searchParams.get("examTerm");
        const schoolName = searchParams.get("schoolName") || undefined;

        if (!studentId || !examTerm) return createErrorResponse(400, "Missing studentId or examTerm");

        const parentService = new ParentsService();
        const isParent = await parentService.isParentOf(user.uid, studentId, tenantId);
        if (!isParent) return createErrorResponse(403, "Access denied");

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
