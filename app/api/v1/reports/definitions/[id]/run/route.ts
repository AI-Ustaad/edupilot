// POST /api/v1/reports/definitions/[id]/run — run a definition on demand
// (Top 10 #10). Default returns a JSON summary; `?format=csv` downloads
// the report as a CSV file. The run is recorded in `report_runs` either way.
export const dynamic = 'force-dynamic';
import { NextResponse } from "next/server";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ReportDefinitionRepository } from "@/repositories/report-definition.repository";
import { ReportRunRepository } from "@/repositories/report-run.repository";
import { ReportBuilderService, toCSV, reportFileName } from "@/services/report-builder.service";
import { AuditService } from "@/services/AuditService";
import { getKarachiDateString } from "@/services/early-warning.service";
import type { TenantContext } from "@/types/api";

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.reports.generate)(async (req: Request, { tenantId, user }: TenantContext) => {
        const segments = new URL(req.url).pathname.split("/").filter(Boolean);
        // .../definitions/<id>/run — the id is the segment before "run".
        const id = segments.length >= 2 ? segments[segments.length - 2] : null;
        if (!id) return createErrorResponse(400, "Report definition ID is required");
        const definition = await new ReportDefinitionRepository().findById(id, tenantId);
        if (!definition) return createErrorResponse(404, "Report definition not found");

        const format = new URL(req.url).searchParams.get("format") || "json";
        try {
          const built = await new ReportBuilderService().buildReport(tenantId, definition);
          const runId = await new ReportRunRepository().record({
            tenantId,
            definitionId: id,
            definitionName: definition.name,
            type: definition.type,
            status: "completed",
            rowCount: built.rows.length,
            dedupeKey: null,
            recipients: [],
            emailed: 0,
            failed: 0,
            error: null,
            triggeredBy: "manual",
          });
          try {
            await new AuditService().log({
              action: "reports.definition.run",
              userId: user?.uid || "system",
              tenantId,
              entityId: id,
              entityType: "report-definition",
              metadata: { name: definition.name, type: definition.type, rowCount: built.rows.length },
            });
          } catch {
            // Audit is best-effort.
          }
          if (format === "csv") {
            const csv = toCSV(built.columns, built.rows);
            return new NextResponse(csv, {
              headers: {
                "Content-Type": "text/csv",
                "Content-Disposition": `attachment; filename="${reportFileName(definition, getKarachiDateString())}"`,
              },
            });
          }
          return createSuccessResponse({ runId, rowCount: built.rows.length, columns: built.columns, rows: built.rows });
        } catch (e: any) {
          try {
            await new ReportRunRepository().record({
              tenantId,
              definitionId: id,
              definitionName: definition.name,
              type: definition.type,
              status: "failed",
              rowCount: 0,
              dedupeKey: null,
              recipients: [],
              emailed: 0,
              failed: 0,
              error: e?.message || "Report build failed",
              triggeredBy: "manual",
            });
          } catch {
            // Run-log write is best-effort here; the error below still surfaces.
          }
          return createErrorResponse(500, e?.message || "Report build failed");
        }
      })
    )
  )
);
