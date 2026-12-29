export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createApiResponse } from "@/lib/api/response";
import { TenantBrandingService } from "@/services/tenant-branding.service";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import { withDefaultBranding } from "@/lib/tenant/default-branding";
import type { TenantContext } from "@/types/api";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.view)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new TenantBrandingService();
        let branding = await service.getBranding(tenantId);
        
        // If no custom branding or no schoolName, resolve from the
        // tenant's stored data (neutral "Your School" when unconfigured).
        if (!branding || !branding.schoolName) {
          const defaultName = (await resolveSchoolDisplay(tenantId)).name;
          branding = {
            ...(branding || {}),
            tenantId: branding?.tenantId || tenantId,
            schoolName: branding?.schoolName || defaultName,
          } as any;
        }

        // Missing logo/favicon/cover fall back to the shipped neutral
        // defaults; a school-uploaded value always wins.
        return createSuccessResponse(withDefaultBranding(branding || {}));
      })
    )
  )
);

export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.update)(async (req: Request, { tenantId }: TenantContext) => {
        const body = await req.json();
        const {
          schoolName,
          logo,
          favicon,
          coverImage,
          primaryColor,
          secondaryColor,
          customDomain,
          customCSS,
        } = body;
        const service = new TenantBrandingService();
        await service.saveBranding(tenantId, {
          schoolName,
          logo,
          favicon,
          coverImage,
          primaryColor,
          secondaryColor,
          customDomain,
          customCSS,
        });
        return createApiResponse(200, null, "Branding updated");
      })
    )
  )
);
