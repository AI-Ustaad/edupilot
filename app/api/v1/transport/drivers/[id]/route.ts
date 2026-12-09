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
        const drivers = await service.listDrivers(tenantId);
        const driver = drivers.find((d) => d.id === id);
        if (!driver) {
          return createErrorResponse(404, "Driver not found");
        }
        return createSuccessResponse(driver);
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
        // Assignment shortcuts: { routeId } or { busId } assign the driver
        // to a route / bus while keeping the driver <-> route mirrors in sync.
        if (typeof body?.routeId === "string" && Object.keys(body).length === 1) {
          const driver = await service.assignDriverToRoute(id, body.routeId, tenantId, user.uid);
          return createSuccessResponse(driver, { message: "Driver assigned to route" });
        }
        if (Object.keys(body ?? {}).length === 1 && "busId" in body) {
          const driver = await service.assignDriverToBus(id, body.busId ?? null, tenantId, user.uid);
          return createSuccessResponse(driver, { message: "Driver assigned to bus" });
        }
        const driver = await service.updateDriver(id, body, tenantId, user.uid);
        return createSuccessResponse(driver, { message: "Driver updated successfully" });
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
        const drivers = await service.listDrivers(tenantId);
        if (!drivers.some((d) => d.id === id)) {
          return createErrorResponse(404, "Driver not found");
        }
        await service.deleteDriver(id, tenantId, user.uid);
        return createSuccessResponse(null, { message: "Driver deleted successfully" });
      })
    )
  )
);
