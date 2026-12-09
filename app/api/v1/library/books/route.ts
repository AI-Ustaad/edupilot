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
        const category = url.searchParams.get("category") || undefined;
        const books = await service.listCatalogue(tenantId, { category });
        return createSuccessResponse(books);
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
          const book = await service.addCatalogueBook(body, tenantId, user.uid);
          return createApiResponse(201, book, "Book added to the library catalogue");
        } catch (err) {
          if (err instanceof LibraryError) return createErrorResponse(400, err.message);
          throw err;
        }
      })
    )
  )
);
