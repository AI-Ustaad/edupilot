export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { LibraryService } from "@/services/library.service";
import { LibraryError } from "@/types/library";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { TenantContext } from "@/types/api";

function getIdFromUrl(req: Request): string {
  const url = new URL(req.url);
  const segments = url.pathname.split("/");
  return segments[segments.length - 1];
}

export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.library.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const service = new LibraryService();
        const id = getIdFromUrl(req);
        const body = await req.json();
        try {
          await service.updateCatalogueBook(id, body, tenantId, user.uid);
        } catch (err) {
          if (err instanceof LibraryError && err.code === "BOOK_NOT_FOUND") {
            return createErrorResponse(404, err.message);
          }
          throw err;
        }
        return createSuccessResponse({ success: true });
      })
    )
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.library.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const service = new LibraryService();
        const id = getIdFromUrl(req);
        try {
          await service.deleteCatalogueBook(id, tenantId, user.uid);
        } catch (err) {
          if (err instanceof LibraryError && err.code === "ACTIVE_LOANS_EXIST") {
            return createErrorResponse(400, err.message);
          }
          throw err;
        }
        return createSuccessResponse({ success: true });
      })
    )
  )
);
