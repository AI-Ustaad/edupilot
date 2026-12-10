export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { IdCardService } from "@/services/id-card.service";
import { AcademicYearService } from "@/services/academic-year.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

/**
 * GET /api/v1/parents/id-card?studentId=…
 * Parent download of their own child's CR80 ID card (PDF). Other children → 403.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const schoolName = searchParams.get("schoolName") || undefined;

        if (!studentId) return createErrorResponse(400, "Missing studentId");

        const parentService = new ParentsService();
        const isParent = await parentService.isParentOf(user.uid, studentId, tenantId);
        if (!isParent) return createErrorResponse(403, "Access denied");

        const service = new IdCardService();
        // T2: the session printed on the card is the tenant's current year.
        const { name: academicYear } = await new AcademicYearService().getCurrentAcademicYear(tenantId);
        const pdfBuffer = await service.generateIdCard(tenantId, studentId, schoolName, academicYear);

        return new Response(pdfBuffer as BodyInit, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="id_card_${studentId}.pdf"`,
          },
        });
      })
    )
  )
);
