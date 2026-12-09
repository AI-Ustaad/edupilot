export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { TransportService } from "@/services/transport.service";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { TenantContext } from "@/types/api";

function getIdFromUrl(req: Request): string {
  const url = new URL(req.url);
  const segments = url.pathname.split("/");
  return segments[segments.length - 1];
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.view)(async (req: Request, { tenantId }: TenantContext) => {
        const id = getIdFromUrl(req);
        const service = new TransportService();
        const route = await service.getRoute(id, tenantId);
        if (!route) {
          return createErrorResponse(404, "Route not found");
        }
        return createSuccessResponse(route);
      })
    )
  )
);

export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const id = getIdFromUrl(req);
        const body = await req.json();
        const service = new TransportService();
        const route = await service.updateRoute(id, body, tenantId, user.uid);
        return createSuccessResponse(route, { message: "Route updated successfully" });
      })
    )
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const id = getIdFromUrl(req);
        const service = new TransportService();
        const route = await service.getRoute(id, tenantId);
        if (!route) {
          return createErrorResponse(404, "Route not found");
        }
        await service.deleteRoute(id, tenantId, user.uid);
        return createSuccessResponse(null, { message: "Route deleted successfully" });
      })
    )
  )
);
