// Admin CRM application detail + stage moves + notes.
//   GET   /api/v1/admissions/applications/[id] — full application (admin only)
//   PATCH /api/v1/admissions/applications/[id]
//         { "stage": "contacted" } — move along the pipeline
//         { "note": "..." }        — append a note (tagged with current stage)
//   DELETE — soft-delete the inquiry (admissions.delete; enrolled refused)
export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import {
  StageMoveSchema,
  ApplicationNoteSchema,
} from "@/validators/admission/AdmissionApplicationValidator";
import type { TenantContext } from "@/types/api";

// Route context (params) travels on the 2nd arg through the wrappers;
// fall back to the URL tail like app/api/v1/assignments/[id]/route.ts.
function getIdFromContextOrUrl(req: Request, context: any): string {
  const fromParams = String(context?.params?.id || "").trim();
  if (fromParams) return fromParams;
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] || "";
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.admissions.view)(
        async (req: Request, context: TenantContext & { params?: { id: string } }) => {
          const { tenantId } = context;
          const service = new AdmissionsPortalService();
          const application = await service.getApplication(tenantId, getIdFromContextOrUrl(req, context));
          if (!application) {
            return createErrorResponse(404, "Application not found");
          }
          return createSuccessResponse(application);
        }
      )
    )
  )
);

export const PATCH = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.admissions.update)(
        async (req: Request, context: TenantContext & { params?: { id: string } }) => {
          const { tenantId, user } = context;
          const applicationId = getIdFromContextOrUrl(req, context);
          let body: any;
          try {
            body = await req.json();
          } catch {
            return createErrorResponse(400, "Invalid JSON");
          }

          const service = new AdmissionsPortalService();
          const authorName = (user as any)?.displayName || (user as any)?.name || undefined;

          if (typeof body?.stage === "string") {
            const parsed = StageMoveSchema.safeParse({ stage: body.stage });
            if (!parsed.success) {
              return createErrorResponse(400, "Stage is not a valid pipeline stage");
            }
            const updated = await service.moveStage(
              tenantId,
              applicationId,
              parsed.data.stage,
              user.uid
            );
            return createSuccessResponse(updated, { message: "Application stage updated" });
          }

          if (typeof body?.note === "string") {
            const parsed = ApplicationNoteSchema.safeParse({ note: body.note });
            if (!parsed.success) {
              return createErrorResponse(400, "Note must not be empty");
            }
            const updated = await service.addNote(
              tenantId,
              applicationId,
              parsed.data.note,
              user.uid,
              authorName
            );
            return createSuccessResponse(updated, { message: "Note added" });
          }

          if (body?.followUpDate !== undefined || typeof body?.source === "string") {
            const updated = await service.updateCrmFields(
              tenantId, applicationId,
              { followUpDate: body.followUpDate ?? null, source: body.source },
              user.uid
            );
            return createSuccessResponse(updated, { message: "Follow-up updated" });
          }

          return createErrorResponse(400, "Provide a stage, a note, or a follow-up date");
        }
      )
    )
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.admissions.delete)(
        async (req: Request, context: TenantContext & { params?: { id: string } }) => {
          const { tenantId, user } = context;
          const service = new AdmissionsPortalService();
          try {
            await service.deleteApplication(tenantId, getIdFromContextOrUrl(req, context), user.uid);
          } catch (err: any) {
            if (String(err?.message || "").includes("not found")) {
              return createErrorResponse(404, err.message);
            }
            if (String(err?.message || "").includes("enrolled")) {
              return createErrorResponse(400, err.message);
            }
            throw err;
          }
          return createSuccessResponse(null, { message: "Inquiry deleted" });
        }
      )
    )
  )
);
