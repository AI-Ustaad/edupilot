export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { QuizService } from "@/services/quiz.service";
import type { TenantContext } from "@/types/api";

// POST /api/v1/quizzes/:id/start — start (or resume) a timed exam attempt.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.quizzes.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const quizId = new URL(req.url).pathname.split("/").filter(Boolean).slice(-2)[0] || body.quizId;
        if (!quizId || !body.studentId) {
          return createErrorResponse(400, "quizId and studentId are required");
        }
        const service = new QuizService();
        const attempt = await service.startExam({ quizId, studentId: body.studentId, studentName: body.studentName }, tenantId, user.uid);
        return createApiResponse(201, attempt, "Exam attempt started");
      })
    )
  )
);
