// app/api/v1/behavior/[id]/route.ts
// DELETE one behavior log. BehaviorService.deleteBehaviorLog removes the log
// document and reverses the points it added to the student's behaviorPoints
// total, so the total stays honest after the entry is gone.
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { BehaviorService } from "@/services/behavior.service";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.behavior.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const segments = url.pathname.split("/").filter(Boolean);
        const logId = segments[segments.length - 1];

        if (!logId || logId === "behavior") {
          return createErrorResponse(400, "Behavior log ID is required");
        }

        const service = new BehaviorService();
        await service.deleteBehaviorLog(logId, tenantId, user.uid);

        return createSuccessResponse(null, { message: "Behavior entry deleted successfully" });
      })
    )
  )
);
