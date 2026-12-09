export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { TransportService } from "@/services/transport.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

// Parent-scoped transport view: a parent sees ONLY their own children's
// route / stop / driver. ?studentId=<id> returns one child (403 unless the
// caller is that child's parent); without it, all linked children.
// Same scoping pattern as GET /api/v1/parents/attendance.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get("studentId") ?? undefined;
        const service = new TransportService();

        if (studentId) {
          try {
            const child = await service.getChildTransport(user.uid, studentId, tenantId);
            return createSuccessResponse([child]);
          } catch (e: any) {
            if (e?.message === "Access denied") return createErrorResponse(403, "Access denied");
            if (e?.message === "Student not found") return createErrorResponse(404, "Student not found");
            throw e;
          }
        }

        const children = await service.listChildrenTransport(user.uid, tenantId);
        return createSuccessResponse(children);
      })
    )
  )
);
