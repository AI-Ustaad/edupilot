export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createApiResponse } from "@/lib/api/response";
import { TransportService } from "@/services/transport.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.view)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new TransportService();
        const drivers = await service.listDrivers(tenantId);
        return createSuccessResponse(drivers);
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.create)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const service = new TransportService();
        const driver = await service.createDriver(body, tenantId, user.uid);
        return createApiResponse(201, driver, "Driver created successfully");
      })
    )
  )
);
