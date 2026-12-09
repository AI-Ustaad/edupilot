// GET /api/v1/admissions/applications — admin CRM list. Optional
// ?stage= filter. Auth + tenant + admissions.view permission.
export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ADMISSION_STAGES } from "@/entities/admission-application.entity";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.admissions.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const stageParam = searchParams.get("stage") || undefined;
        if (stageParam && !(ADMISSION_STAGES as readonly string[]).includes(stageParam)) {
          return createErrorResponse(400, "Invalid stage filter");
        }

        const service = new AdmissionsPortalService();
        const applications = await service.listApplications(
          tenantId,
          stageParam as any
        );
        return createSuccessResponse(applications);
      })
    )
  )
);
