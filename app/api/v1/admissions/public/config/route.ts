// GET /api/v1/admissions/public/config — public school info for the
// admissions form: school name + the classes a parent can apply for.
// No login. Tenant comes from ADMISSIONS_TENANT_ID; unconfigured -> 503.
export const dynamic = "force-dynamic";
import { withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { resolvePublicAdmissionsTenant } from "@/lib/admissions/public-tenant";
import { SectionRepository } from "@/repositories/section.repository";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";

function classSortKey(label: string): number {
  const n = parseInt(label.replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : 999;
}

export const GET = withErrorHandler(async () => {
  const tenant = await resolvePublicAdmissionsTenant();
  if (!tenant) {
    return createErrorResponse(503, "Online admissions are not configured for this school yet.");
  }

  // Read-only list of the school's real sections (no reconcile/write on
  // a public GET). Distinct canonical class labels, numeric order.
  const sectionRepo = new SectionRepository();
  const sections = await sectionRepo.findAll(tenant.tenantId);
  const classes = Array.from(
    new Set(
      sections
        .filter((s: any) => !s.deleted && s.classGrade)
        .map((s: any) => formatClassLabel(s.classGrade))
        .filter(Boolean)
    )
  ).sort((a, b) => classSortKey(a) - classSortKey(b) || a.localeCompare(b));

  return createSuccessResponse({
    schoolName: tenant.schoolName,
    classes,
  });
});
