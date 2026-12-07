export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { HomeworkService } from "@/services/homework.service";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// Parent-scoped homework: ONLY the linked children's class+section.
// The school-wide GET /api/v1/homework returns all homework, so the parent
// role must never be granted homework.view — this route filters server-side.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') ?? undefined;

        const parentService = new ParentsService();
        let childIds = await parentService.getChildIds(user.uid, tenantId);
        if (studentId) {
          const isParent = await parentService.isParentOf(user.uid, studentId, tenantId);
          if (!isParent) return createErrorResponse(403, "Access denied");
          childIds = [studentId];
        }
        if (childIds.length === 0) return createSuccessResponse([]);

        const children = await parentService.getChildren(user.uid, tenantId);
        const childById = new Map(children.map((c: any) => [c.id, c]));

        const homeworkService = new HomeworkService();
        const allHomework = await homeworkService.listHomework(tenantId);

        const homework = allHomework.filter((h: any) =>
          childIds.some((id) => {
            const child = childById.get(id) as any;
            if (!child) return false;
            return (
              formatClassLabel(h.classGrade) === formatClassLabel(child.classGrade) &&
              cleanSectionName(h.section) === cleanSectionName(child.section)
            );
          })
        );

        return createSuccessResponse(homework);
      })
    )
  )
);
