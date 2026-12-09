export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { TransportService } from "@/services/transport.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

// GET ?routeId=<id>&tripDate=YYYY-MM-DD&direction=pickup|dropoff — boarding
// rows for one trip.
// POST { routeId, tripDate, direction, studentId, stopId?, status } — mark
// boarding. Idempotent per trip: re-marking the same student+trip updates
// the existing row, never creates a duplicate.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.view)(async (req: Request, { tenantId }: TenantContext) => {
        const url = new URL(req.url);
        const routeId = url.searchParams.get("routeId");
        const tripDate = url.searchParams.get("tripDate");
        const direction = url.searchParams.get("direction");
        if (!routeId || !tripDate || (direction !== "pickup" && direction !== "dropoff")) {
          return createErrorResponse(400, "routeId, tripDate and direction (pickup|dropoff) are required");
        }
        const service = new TransportService();
        const rows = await service.listBoarding(routeId, tripDate, direction, tenantId);
        return createSuccessResponse(rows);
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.mark)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const service = new TransportService();
        const record = await service.markBoarding(body, tenantId, user.uid);
        return createSuccessResponse(record, { message: "Boarding marked" });
      })
    )
  )
);
