export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AcademicYearService } from "@/services/academic-year.service";
import type { TenantContext } from "@/types/api";

// POST /api/v1/academic-year/[id]/set-current — make an existing year
// the tenant's current year (atomic single-current switch in the
// repository; audited in the service). Admin-only at the same level
// as academic-year creation. This is also how legacy dual-Current
// data is corrected: choosing one year unsets Current on all others.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.academicYear.update)(
        async (req: Request, context: TenantContext & { params?: { id?: string } }) => {
          const segments = new URL(req.url).pathname.split("/").filter(Boolean);
          const id = context?.params?.id || segments[segments.length - 2] || "";
          if (!id) {
            return createErrorResponse(400, "Academic year ID is missing");
          }
          const service = new AcademicYearService();
          const result = await service.setCurrent(id, context.tenantId, context.user?.uid ?? "");
          return createSuccessResponse(result, { message: "Current academic year updated" });
        }
      )
    )
  )
);
