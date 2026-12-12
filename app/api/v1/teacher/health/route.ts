export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { HealthService } from "@/services/health.service";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";
import { isTenantAdmin } from "@/lib/auth/rbac-guard";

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
          // 12 Dec 2026 audit: Class Health is in the admin menu, but the
          // teacher scoping (assigned classes by staff email) returned []
          // for admins — "No students in your assigned classes yet" with
          // 49 students enrolled. Tenant admins see the whole directory
          // (same essential fields; listDirectory shape renders unchanged).
          if (isTenantAdmin(user.role)) {
            const directory = await service.listDirectory(tenantId);
            if (studentId) {
              const entry = directory.find((e) => e.studentId === studentId);
              if (!entry) return createErrorResponse(404, "Student not found");
              return createSuccessResponse(entry);
            }
            return createSuccessResponse(directory);
          }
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
