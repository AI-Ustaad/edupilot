export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import { HealthService } from "@/services/health.service";
import type { TenantContext } from "@/types/api";

function getStudentId(req: Request): string {
  const url = new URL(req.url);
  return decodeURIComponent(url.pathname.split("/").pop() || "");
}

// GET /api/v1/admin/health/[studentId] — one student's full health record.
// PUT — upsert it. DELETE — remove it (admin only, all three).
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.view)(async (req: Request, { tenantId }: TenantContext) => {
        const studentId = getStudentId(req);
        if (!studentId) return createErrorResponse(400, "studentId is required");
        const service = new HealthService();
        const record = await service.getHealth(studentId, tenantId);
        if (!record) return createErrorResponse(404, "Student not found");
        return createSuccessResponse(record);
      })
    )
  )
);

export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const studentId = getStudentId(req);
        if (!studentId) return createErrorResponse(400, "studentId is required");
        const body = await req.json().catch(() => null);
        const service = new HealthService();
        try {
          const record = await service.upsertHealth(studentId, body ?? {}, tenantId, user.uid);
          return createSuccessResponse(record);
        } catch (err: any) {
          if (String(err?.message || "").includes("not found")) {
            return createErrorResponse(404, err.message);
          }
          throw err;
        }
      })
    )
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const studentId = getStudentId(req);
        if (!studentId) return createErrorResponse(400, "studentId is required");
        const service = new HealthService();
        try {
          await service.deleteHealth(studentId, tenantId, user.uid);
          return createSuccessResponse(null, { message: "Health record deleted" });
        } catch (err: any) {
          if (String(err?.message || "").includes("not found")) {
            return createErrorResponse(404, err.message);
          }
          throw err;
        }
      })
    )
  )
);
