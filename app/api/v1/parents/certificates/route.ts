export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { CertificateService } from "@/services/certificate.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

/**
 * GET /api/v1/parents/certificates?studentId=…&type=degree|transfer
 * Parent download of their own child's certificate (PDF). Other children → 403.
 */
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const studentId = searchParams.get("studentId");
        const type = (searchParams.get("type") || "degree") as "degree" | "transfer";

        if (!studentId) return createErrorResponse(400, "Missing studentId");

        const parentService = new ParentsService();
        const isParent = await parentService.isParentOf(user.uid, studentId, tenantId);
        if (!isParent) return createErrorResponse(403, "Access denied");

        const service = new CertificateService();
        const pdfBuffer = await service.generateCertificate(tenantId, studentId, type);

        return new Response(pdfBuffer as BodyInit, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="certificate_${studentId}.pdf"`,
          },
        });
      })
    )
  )
);
