export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { TransportService } from "@/services/transport.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

// GET ?routeId=<id> — students assigned to a route.
// POST { studentId, routeId | null, stopId | null } — assign a student to a
// route+stop, or unassign them (routeId null). A stop must belong to the route.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.view)(async (req: Request, { tenantId }: TenantContext) => {
        const url = new URL(req.url);
        const routeId = url.searchParams.get("routeId");
        if (!routeId) {
          return createErrorResponse(400, "routeId is required");
        }
        const service = new TransportService();
        const students = await service.listAssignedStudents(routeId, tenantId);
        return createSuccessResponse(students);
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.transport.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const service = new TransportService();
        await service.assignStudent(body?.studentId, body?.routeId ?? null, body?.stopId ?? null, tenantId, user.uid);
        return createSuccessResponse(null, {
          message: body?.routeId ? "Student assigned to route" : "Student removed from transport",
        });
      })
    )
  )
);
