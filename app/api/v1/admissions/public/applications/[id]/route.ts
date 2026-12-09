// GET /api/v1/admissions/public/applications/[id] — public status lookup
// by application ID. No login: the application ID itself is the
// credential (unguessable Firestore id). An unknown ID answers 404 and
// never reveals whether any other application exists; the response
// carries only the public status view (no guardian contact details,
// no notes, no DOB).
export const dynamic = "force-dynamic";
import { withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { resolvePublicAdmissionsTenant } from "@/lib/admissions/public-tenant";

// Route context (params) travels on the 2nd arg through the wrappers;
// fall back to the URL tail like app/api/v1/assignments/[id]/route.ts.
function getIdFromContextOrUrl(req: Request, context: any): string {
  const fromParams = String(context?.params?.id || "").trim();
  if (fromParams) return fromParams;
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] || "";
}

export const GET = withErrorHandler(
  async (req: Request, context: any) => {
    const tenant = await resolvePublicAdmissionsTenant();
    if (!tenant) {
      return createErrorResponse(503, "Online admissions are not configured for this school yet.");
    }

    const applicationId = getIdFromContextOrUrl(req, context);
    if (!applicationId) {
      return createErrorResponse(400, "Application ID is required");
    }

    const service = new AdmissionsPortalService();
    const status = await service.getPublicStatus(tenant.tenantId, applicationId);
    if (!status) {
      return createErrorResponse(404, "No application found for this Application ID.");
    }

    return createSuccessResponse(status);
  }
);
