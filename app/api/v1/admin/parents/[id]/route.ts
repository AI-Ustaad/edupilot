// app/api/v1/admin/parents/[id]/route.ts
// DELETE a registered parent portal account. Wires up the existing
// ParentsService.deleteParent (hard-deletes the parent Firestore document,
// writes the audit entry, invalidates the dashboard cache and publishes
// parent.deleted) — the useDeleteParent hook already called this endpoint,
// but no route and no UI button existed, so portal accounts could never
// be removed. Guardian rows on the Parents page are NOT real parent
// documents (synthetic `guardian_<studentId>` ids aggregated from student
// admission profiles), so only "Registered Portal User" rows may call this.
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ParentsService } from "@/services/parents.service";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const segments = url.pathname.split("/").filter(Boolean);
        const parentId = segments[segments.length - 1];

        if (!parentId || parentId === "parents") {
          return createErrorResponse(400, "Parent ID is required");
        }

        const service = new ParentsService();
        await service.deleteParent(parentId, tenantId, user.uid);

        return createSuccessResponse(null, { message: "Parent deleted successfully" });
      })
    )
  )
);
