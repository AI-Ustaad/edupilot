export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createErrorResponse, createApiResponse } from "@/lib/api/response";
import { QuizService } from "@/services/quiz.service";
import { assertParentLinkedToStudent } from "@/lib/lms/parent-scope";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// POST /api/v1/parents/exams/submit — submit a timed exam attempt on behalf
// of a linked child. The attempt window + duplicate guard are enforced
// server-side in QuizService; the result is auto-graded instantly.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        if (!body.quizId || !body.studentId || !body.answers) {
          return createErrorResponse(400, "Missing required fields: quizId, studentId, answers");
        }
        await assertParentLinkedToStudent(user.uid, body.studentId, tenantId);
        const service = new QuizService();
        const result = await service.submitQuiz(body, tenantId, user.uid);
        return createApiResponse(201, result, "Exam submitted successfully");
      })
    )
  )
);
