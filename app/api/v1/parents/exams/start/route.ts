export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createErrorResponse, createApiResponse } from "@/lib/api/response";
import { QuizService } from "@/services/quiz.service";
import { assertParentLinkedToStudent } from "@/lib/lms/parent-scope";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// POST /api/v1/parents/exams/start — start (or resume) a timed exam attempt
// on behalf of a linked child. The attempt window is enforced server-side.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        if (!body.quizId || !body.studentId) {
          return createErrorResponse(400, "quizId and studentId are required");
        }
        await assertParentLinkedToStudent(user.uid, body.studentId, tenantId);
        const service = new QuizService();
        const attempt = await service.startExam(
          { quizId: body.quizId, studentId: body.studentId, studentName: body.studentName },
          tenantId,
          user.uid
        );
        return createApiResponse(201, attempt, "Exam attempt started");
      })
    )
  )
);
