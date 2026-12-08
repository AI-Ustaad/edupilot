// GET /api/v1/reports/definitions — list report definitions (Top 10 #10)
// POST /api/v1/reports/definitions — create a report definition
export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ReportDefinitionRepository } from "@/repositories/report-definition.repository";
import { validateDefinition } from "@/services/report-builder.service";
import { AuditService } from "@/services/AuditService";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.view)(async (req: Request, { tenantId }: TenantContext) => {
        const repo = new ReportDefinitionRepository();
        const definitions = await repo.listByTenant(tenantId);
        return createSuccessResponse({ definitions });
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.create)(async (req: Request, { tenantId, user }: TenantContext) => {
        let body: any;
        try {
          body = await req.json();
        } catch {
          return createErrorResponse(400, "Invalid JSON body");
        }
        const errors = validateDefinition(body);
        if (errors.length > 0) {
          return createErrorResponse(400, errors.join("; "), errors);
        }
        const repo = new ReportDefinitionRepository();
        const id = await repo.create(tenantId, {
          name: String(body.name).trim(),
          type: body.type,
          filters: body.filters ?? {},
          columns: Array.isArray(body.columns) ? body.columns : [],
          schedule: body.schedule ?? { frequency: "none", recipients: [], enabled: false },
          createdBy: user?.uid,
        });
        const definition = await repo.findById(id, tenantId);
        try {
          await new AuditService().log({
            action: "reports.definition.created",
            userId: user?.uid || "system",
            tenantId,
            entityId: id,
            entityType: "report-definition",
            metadata: { name: body.name, type: body.type },
          });
        } catch {
          // Audit is best-effort; the definition is already saved.
        }
        return createSuccessResponse({ definition });
      })
    )
  )
);
