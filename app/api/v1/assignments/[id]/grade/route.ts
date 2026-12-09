export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AssignmentService } from "@/services/assignment.service";
import type { TenantContext } from "@/types/api";

// POST /api/v1/assignments/:id/grade — teacher grades (or re-grades) a submission.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.assignments.grade)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        if (!body.submissionId || body.marksObtained === undefined) {
          return createErrorResponse(400, "submissionId and marksObtained are required");
        }
        const service = new AssignmentService();
        const result = await service.gradeSubmission(body, tenantId, user.uid);
        return createSuccessResponse(result, { message: "Submission graded successfully" });
      })
    )
  )
);
