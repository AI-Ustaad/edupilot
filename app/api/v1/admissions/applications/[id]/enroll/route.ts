// POST /api/v1/admissions/applications/[id]/enroll — enrol an APPROVED
// application: creates the student via StudentService (same flow as the
// staff OCR-admission page) and moves the application to "enrolled".
// Refuses any application whose stage is not "approved".
// Subscription student limit is checked first, like POST /students.
export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { StudentService } from "@/services/StudentService";
import { SubscriptionService } from "@/services/subscription.service";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";

function getIdFromContextOrUrl(req: Request, context: any): string {
  const fromParams = String(context?.params?.id || "").trim();
  if (fromParams) return fromParams;
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  // /api/v1/admissions/applications/<id>/enroll -> id is second from last
  return segments[segments.length - 2] || "";
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.admissions.approve)(
        async (req: Request, context: TenantContext & { params?: { id: string } }) => {
          const { tenantId, user } = context;
          const subscriptionService = new SubscriptionService();
          const studentService = new StudentService();
          const limits = await subscriptionService.getPlanLimits(tenantId);
          await studentService.checkSubscriptionLimit(tenantId, limits.maxStudents, 1);

          const service = new AdmissionsPortalService();
          const result = await service.enroll(tenantId, getIdFromContextOrUrl(req, context), user.uid);
          return createSuccessResponse(
            { application: result.application, studentId: result.studentId },
            { message: "Application enrolled — student created" }
          );
        }
      )
    )
  )
);
