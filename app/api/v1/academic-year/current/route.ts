export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { AcademicYearService } from "@/services/academic-year.service";
import type { TenantContext } from "@/types/api";

// GET /api/v1/academic-year/current — the tenant's current academic year.
// Auth + tenant only (the existing equivalent of GET /api/v1/academic-year,
// which carries no permission gate): teachers/parents/students do not hold
// settings.view (see lib/auth/roles.ts), yet the current-year hook is used on
// the marks/exams/result pages they work in — gating on settings.view would
// 403 them. Reads never write: with no stored current record the service
// derives the year from today's date.
export const GET = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId }: TenantContext) => {
      const service = new AcademicYearService();
      const data = await service.getCurrentAcademicYear(tenantId);
      return createSuccessResponse(data);
    })
  )
);
