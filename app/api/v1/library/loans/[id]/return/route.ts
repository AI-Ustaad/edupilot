export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { LibraryService } from "@/services/library.service";
import { LibraryError } from "@/types/library";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { TenantContext } from "@/types/api";

function getLoanIdFromUrl(req: Request): string {
  const url = new URL(req.url);
  const segments = url.pathname.split("/").filter(Boolean);
  // .../library/loans/<loanId>/return
  return segments[segments.length - 2];
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.library.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const service = new LibraryService();
        const loanId = getLoanIdFromUrl(req);
        try {
          const loan = await service.returnBook(loanId, tenantId, user.uid);
          return createSuccessResponse(loan);
        } catch (err) {
          if (err instanceof LibraryError) {
            const status = err.code === "LOAN_NOT_FOUND" ? 404 : 400;
            return createErrorResponse(status, err.message);
          }
          throw err;
        }
      })
    )
  )
);
