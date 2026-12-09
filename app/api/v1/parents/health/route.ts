export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { HealthService } from "@/services/health.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/parents/health — own child's health record(s) ONLY.
// ?studentId=<id> returns that child's record; without it, all of the
// parent's own children. Any other child → 403 (isParentOf check in
// HealthService — a parent can never see another child's health data).
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') ?? undefined;
        const service = new HealthService();
        try {
          if (studentId) {
            const record = await service.getHealthForParent(user.uid, studentId, tenantId);
            if (!record) return createErrorResponse(404, "Student not found");
            return createSuccessResponse(record);
          }
          const records = await service.listHealthForParent(user.uid, tenantId);
          return createSuccessResponse(records);
        } catch (err: any) {
          if (String(err?.message || "").startsWith("Access denied")) {
            return createErrorResponse(403, "Access denied");
          }
          throw err;
        }
      })
    )
  )
);
