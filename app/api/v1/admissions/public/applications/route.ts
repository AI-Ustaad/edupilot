// POST /api/v1/admissions/public/applications — submit an admission
// application. No login. Rate-limited per IP. Returns only the tracking
// details the applicant needs (application ID); guardian contact details
// are never echoed back.
export const dynamic = "force-dynamic";
import { withErrorHandler } from "@/route-helpers";
import { buildRequestContext } from "@/route-helpers/request-context";
import {
  createErrorResponse,
  createApiResponse,
} from "@/lib/api/response";
import { PublicApplicationSchema } from "@/validators/admission/AdmissionApplicationValidator";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { resolvePublicAdmissionsTenant } from "@/lib/admissions/public-tenant";
import { checkAdmissionsRateLimit } from "@/lib/ratelimit";

export const POST = withErrorHandler(async (req: Request) => {
  const context = buildRequestContext(req);
  const { success } = await checkAdmissionsRateLimit(context.ip);
  if (!success) {
    return createErrorResponse(
      429,
      "Too many applications from this address. Please try again in a minute."
    );
  }

  const tenant = await resolvePublicAdmissionsTenant();
  if (!tenant) {
    return createErrorResponse(503, "Online admissions are not configured for this school yet.");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return createErrorResponse(400, "Invalid JSON");
  }

  const parsed = PublicApplicationSchema.safeParse(body);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    return createErrorResponse(400, "Please check the application form.", errors);
  }

  const service = new AdmissionsPortalService();
  const application = await service.submitApplication(tenant.tenantId, parsed.data);

  return createApiResponse(
    201,
    {
      applicationId: application.applicationId,
      studentName: `${application.studentFirstName} ${application.studentLastName}`.trim(),
      classAppliedFor: application.classAppliedFor,
      stage: application.stage,
    },
    "Application submitted"
  );
});
