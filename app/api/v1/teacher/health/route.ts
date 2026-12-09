export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { HealthService } from "@/services/health.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/teacher/health — essential health info for the teacher's own
// class students ONLY (blood group, allergies, chronic conditions,
// emergency contacts — no doctor details, no medical notes).
// ?studentId=<id> returns that one student; without it, all students in
// the teacher's assigned classes. A student outside their classes → 403.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') ?? undefined;
        const service = new HealthService();
        try {
          if (studentId) {
            const entry = await service.getStudentHealthForTeacher(user.email, studentId, tenantId);
            return createSuccessResponse(entry);
          }
          const entries = await service.getHealthForTeacher(user.email, tenantId);
          return createSuccessResponse(entries);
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
