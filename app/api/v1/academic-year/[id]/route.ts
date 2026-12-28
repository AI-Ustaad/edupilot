export const dynamic = 'force-dynamic';

import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AcademicYearService } from "@/services/academic-year.service";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const GET = withAuth(
  withTenant(
    withErrorHandler(async (req: Request, context: any) => {
      const { params, tenantId } = context || {};
      const { id } = params || {};

      if (!id) {
        return createErrorResponse(400, "Academic year ID is missing");
      }

      const service = new AcademicYearService();
      const doc = await service.findById(id, tenantId);

      if (!doc) {
        return createErrorResponse(404, "Academic year not found");
      }

      return createSuccessResponse({ ...doc, id: doc.id }, { message: "Academic year retrieved" });
    })
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.academicYear.delete)(async (_req: Request, context: any) => {
        const { params, tenantId, user } = context || {};
        const { id } = params || {};
        if (!id) return createErrorResponse(400, "Academic year ID is missing");
        try {
          await new AcademicYearService().delete(id, tenantId, user.uid);
        } catch (err: any) {
          if (String(err?.message || "").includes("current academic year")) {
            return createErrorResponse(409, err.message);
          }
          throw err;
        }
        return createSuccessResponse({ deleted: id }, { message: "Academic year deleted" });
      })
    )
  )
);
