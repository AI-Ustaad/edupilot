// GET /api/v1/reports/definitions/[id] — one definition
// PATCH — update a definition (name / filters / columns / schedule)
// DELETE — delete a definition (its run history is kept)
//
// The id comes from the URL path (same pattern as the parents [id] route):
// withPermission only forwards the tenant context, not Next.js params.
export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ReportDefinitionRepository } from "@/repositories/report-definition.repository";
import { validateDefinition } from "@/services/report-builder.service";
import { AuditService } from "@/services/AuditService";
import type { TenantContext } from "@/types/api";

function idFromUrl(req: Request): string | null {
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const id = segments[segments.length - 1];
  return id && id !== "definitions" ? id : null;
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.view)(async (req: Request, { tenantId }: TenantContext) => {
        const id = idFromUrl(req);
        if (!id) return createErrorResponse(400, "Report definition ID is required");
        const definition = await new ReportDefinitionRepository().findById(id, tenantId);
        if (!definition) return createErrorResponse(404, "Report definition not found");
        return createSuccessResponse({ definition });
      })
    )
  )
);

export const PATCH = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const id = idFromUrl(req);
        if (!id) return createErrorResponse(400, "Report definition ID is required");
        const repo = new ReportDefinitionRepository();
        const existing = await repo.findById(id, tenantId);
        if (!existing) return createErrorResponse(404, "Report definition not found");
        let body: any;
        try {
          body = await req.json();
        } catch {
          return createErrorResponse(400, "Invalid JSON body");
        }
        const merged = {
          name: body.name ?? existing.name,
          type: body.type ?? existing.type,
          filters: body.filters ?? existing.filters ?? {},
          columns: body.columns ?? existing.columns ?? [],
          schedule: body.schedule ?? existing.schedule ?? { frequency: "none", recipients: [], enabled: false },
        };
        const errors = validateDefinition(merged);
        if (errors.length > 0) {
          return createErrorResponse(400, errors.join("; "), errors);
        }
        await repo.update(id, merged, tenantId);
        const definition = await repo.findById(id, tenantId);
        try {
          await new AuditService().log({
            action: "reports.definition.updated",
            userId: user?.uid || "system",
            tenantId,
            entityId: id,
            entityType: "report-definition",
            metadata: { name: merged.name, type: merged.type },
          });
        } catch {
          // Audit is best-effort.
        }
        return createSuccessResponse({ definition });
      })
    )
  )
);

export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const id = idFromUrl(req);
        if (!id) return createErrorResponse(400, "Report definition ID is required");
        const repo = new ReportDefinitionRepository();
        const existing = await repo.findById(id, tenantId);
        if (!existing) return createErrorResponse(404, "Report definition not found");
        await repo.delete(id, tenantId);
        try {
          await new AuditService().log({
            action: "reports.definition.deleted",
            userId: user?.uid || "system",
            tenantId,
            entityId: id,
            entityType: "report-definition",
            metadata: { name: existing.name, type: existing.type },
          });
        } catch {
          // Audit is best-effort.
        }
        return createSuccessResponse({ deleted: true });
      })
    )
  )
);
