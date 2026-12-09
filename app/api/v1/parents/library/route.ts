export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { LibraryService } from "@/services/library.service";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// Parent portal: a parent sees ONLY their own children's issued books.
// Scoping follows the parents/fees route — resolve the parent's child ids
// from the portal parent doc (by Auth UID) and never query anything else.
// A ?studentId= outside the parent's children returns an empty list.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId');

        const parentService = new ParentsService();
        const childIds = await parentService.getChildIds(user.uid, tenantId);
        if (childIds.length === 0) return createSuccessResponse([]);

        const wanted = studentId ? childIds.filter((id) => id === studentId) : childIds;
        if (wanted.length === 0) return createSuccessResponse([]);

        const libraryService = new LibraryService();
        const loans = await libraryService.listLoansForStudents(wanted, tenantId);
        return createSuccessResponse(loans);
      })
    )
  )
);
