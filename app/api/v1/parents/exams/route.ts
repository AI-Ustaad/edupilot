export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { QuizService } from "@/services/quiz.service";
import { assertParentLinkedToStudent } from "@/lib/lms/parent-scope";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// Parent-scoped exams: ONLY exam-mode quizzes for the linked children's
// class+section, each with the child's latest attempt + submission (if any).
// The school-wide GET /api/v1/quizzes returns all quizzes, so the parent
// role must never be granted quizzes.view — this route filters server-side.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') ?? undefined;

        const parentService = new ParentsService();
        let childIds = await parentService.getChildIds(user.uid, tenantId);
        if (studentId) {
          await assertParentLinkedToStudent(user.uid, studentId, tenantId, parentService);
          childIds = [studentId];
        }
        if (childIds.length === 0) return createSuccessResponse([]);

        const children = await parentService.getChildren(user.uid, tenantId);
        const childById = new Map(children.map((c: any) => [c.id, c]));

        const quizService = new QuizService();
        const allQuizzes = await quizService.listQuizzes(tenantId);

        const out: any[] = [];
        for (const id of childIds) {
          const child = childById.get(id) as any;
          if (!child) continue;
          const exams = allQuizzes.filter((q: any) =>
            (q.mode ?? "quiz") === "exam" &&
            formatClassLabel(q.classGrade) === formatClassLabel(child.classGrade) &&
            cleanSectionName(q.section) === cleanSectionName(child.section)
          );
          const submissions = await quizService.getSubmissionsForStudent(id, tenantId);
          for (const q of exams) {
            const subs = submissions.filter((s: any) => s.quizId === q.id);
            const attempts = await quizService.getAttemptsForStudent(q.id, id, tenantId);
            const latestAttempt = attempts[0] ?? null;
            out.push({
              ...q,
              studentId: id,
              // Never send correct answers to the parent client.
              questions: (q.questions || []).map((qq: any) => ({
                id: qq.id,
                question: qq.question,
                options: qq.options,
                type: qq.type ?? "single",
                marks: qq.marks ?? 1,
              })),
              attempt: latestAttempt,
              submission: subs[0] ?? null,
            });
          }
        }
        return createSuccessResponse(out);
      })
    )
  )
);
