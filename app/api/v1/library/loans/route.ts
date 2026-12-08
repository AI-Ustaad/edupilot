export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { LibraryService } from "@/services/library.service";
import { LibraryError } from "@/types/library";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.library.view)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new LibraryService();
        const url = new URL(req.url);
        const status = url.searchParams.get("status") as "issued" | "returned" | null;
        const overdueOnly = url.searchParams.get("overdue") === "true";
        const studentId = url.searchParams.get("studentId") || undefined;
        const loans = await service.listLoans(tenantId, {
          status: status === "issued" || status === "returned" ? status : undefined,
          overdueOnly,
          studentId,
        });
        return createSuccessResponse(loans);
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.library.create)(async (req: Request, { tenantId, user }: TenantContext) => {
        const service = new LibraryService();
        const body = await req.json();
        try {
          const loan = await service.issueBook(body, tenantId, user.uid);
          return createApiResponse(201, loan, "Book issued");
        } catch (err) {
          if (err instanceof LibraryError) {
            const status =
              err.code === "BOOK_NOT_FOUND" || err.code === "STUDENT_NOT_FOUND" ? 404 : 400;
            return createErrorResponse(status, err.message);
          }
          throw err;
        }
      })
    )
  )
);
