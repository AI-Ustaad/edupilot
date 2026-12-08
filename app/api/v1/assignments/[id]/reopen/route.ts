export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AssignmentService } from "@/services/assignment.service";
import type { TenantContext } from "@/types/api";

// POST /api/v1/assignments/:id/reopen — teacher resets a graded submission
// to `assigned` (marks/feedback cleared) so the student can resubmit.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.assignments.grade)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        if (!body.submissionId) {
          return createErrorResponse(400, "submissionId is required");
        }
        const service = new AssignmentService();
        await service.reopenSubmission(body.submissionId, tenantId, user.uid);
        return createSuccessResponse(null, { message: "Submission reopened for resubmission" });
      })
    )
  )
);
