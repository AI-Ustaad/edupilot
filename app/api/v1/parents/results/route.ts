export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { MarksService } from "@/services/marks.service";
import { summarizeParentResults } from "@/lib/utils/parentResults";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const parentService = new ParentsService();
        const marksService = new MarksService();
        const children = await parentService.getChildren(user.uid, tenantId);

        // Item 1: one entry per child even if studentIds repeats an id, and
        // marks are deduplicated/grouped with term + overall GPA (canonical
        // grading scale) instead of raw findByStudent rows, which rendered
        // the same term/subject multiple times and carried no GPA.
        const seenChildIds = new Set<string>();
        const uniqueChildren = children.filter((child) => {
          const childId = (child as any).id || "";
          if (!childId || seenChildIds.has(childId)) return false;
          seenChildIds.add(childId);
          return true;
        });

        const results = await Promise.all(
          uniqueChildren.map(async (child) => {
            const childId = (child as any).id || "";
            const marks = await marksService.findByStudent(tenantId, childId);
            const summary = summarizeParentResults(marks as any[]);
            return {
              student: child,
              results: summary.results,
              terms: summary.terms,
              overallGpa: summary.overallGpa,
              totalObtained: summary.totalObtained,
              totalMax: summary.totalMax,
            };
          })
        );

        return createSuccessResponse(results);
      })
    )
  )
);
