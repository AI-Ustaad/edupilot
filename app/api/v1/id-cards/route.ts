export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createErrorResponse } from "@/lib/api/response";
import { IdCardService } from "@/services/id-card.service";
import { AcademicYearService } from "@/services/academic-year.service";
import type { TenantContext } from "@/types/api";

/**
 * GET /api/v1/id-cards?studentId=… — single CR80 student ID card (PDF).
 * POST /api/v1/id-cards { classGrade, section, schoolName? } — bulk cards for a class section.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.idCards.generate)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const schoolName = searchParams.get("schoolName") || undefined;

        if (!studentId) return createErrorResponse(400, "Missing studentId");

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

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.idCards.generate)(async (req: Request, { tenantId }: TenantContext) => {
        const { classGrade, section, schoolName } = await req.json();
        if (!classGrade || !section) {
          return createErrorResponse(400, "Missing fields: classGrade and section are required");
        }

        const service = new IdCardService();
        // T2: the session printed on the cards is the tenant's current year.
        const { name: academicYear } = await new AcademicYearService().getCurrentAcademicYear(tenantId);
        const buffer = await service.generateBulkIdCards(tenantId, classGrade, section, schoolName, academicYear);

        return new Response(buffer as BodyInit, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="id_cards_${classGrade}_${section}.pdf"`,
          },
        });
      })
    )
  )
);
