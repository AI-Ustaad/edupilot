// services/scheduled-report.service.ts
// Scheduled reports (Top 10 #10): the daily cron (GET /api/v1/jobs/
// scheduled-reports, 06:00 UTC) runs every enabled scheduled definition
// whose day matches, builds the report as CSV, emails it to the
// definition's recipients with the CSV attached, and records a run.
//
// Delivery rules:
// - Due: daily = every run; weekly = dayOfWeek matches today; monthly =
//   dayOfMonth matches today. Disabled definitions and `frequency: "none"`
//   never run. The cron runs at 06:00 UTC = 11:00 PKT, so the UTC calendar
//   day is the same as the PKT calendar day — no timezone shift to correct.
// - Dedupe: a `completed` run row for `${definitionId}:${yyyy-mm-dd}`
//   blocks a second send the same day, so a retried or double-fired cron
//   never spams recipients.
// - One email per recipient (Resend `to` is a single address in this
//   codebase's sendEmail). A failed send is recorded on the run as
//   `partial`/`failed`, never silently swallowed.
// - Early-warning definitions email the flags CSV with a short summary in
//   the body; a run with zero flags still sends (empty CSV + "no students
//   flagged") so the school knows the check ran.

import { TenantRepository } from "@/repositories/tenant.repository";
import { ReportDefinitionRepository } from "@/repositories/report-definition.repository";
import { ReportRunRepository } from "@/repositories/report-run.repository";
import { ReportBuilderService, toCSV, reportFileName } from "@/services/report-builder.service";
import { sendEmail } from "@/lib/email";
import { logger } from "@/lib/logger/logger";
import type { ReportDefinitionDocument } from "@/documents/ReportDefinitionDocument";

export interface ScheduledReportRunResult {
  processed: number;
  sent: number;
  skippedDuplicate: number;
  failed: number;
}

export function isReportDue(definition: ReportDefinitionDocument, now: Date): boolean {
  const schedule = definition.schedule;
  if (!schedule?.enabled) return false;
  if (!schedule.frequency || schedule.frequency === "none") return false;
  if (!Array.isArray(schedule.recipients) || schedule.recipients.length === 0) return false;
  if (schedule.frequency === "daily") return true;
  if (schedule.frequency === "weekly") {
    return now.getUTCDay() === (schedule.dayOfWeek ?? 1);
  }
  if (schedule.frequency === "monthly") {
    return now.getUTCDate() === (schedule.dayOfMonth ?? 1);
  }
  return false;
}

export function scheduledRunDedupeKey(definitionId: string, now: Date): string {
  return `${definitionId}:${now.toISOString().slice(0, 10)}`;
}

function stringifyError(error: unknown): string {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export class ScheduledReportService {
  private tenantRepo: TenantRepository;
  private definitionRepo: ReportDefinitionRepository;
  private runRepo: ReportRunRepository;
  private builder: ReportBuilderService;
  private sender: typeof sendEmail;

  constructor(
    tenantRepo?: TenantRepository,
    definitionRepo?: ReportDefinitionRepository,
    runRepo?: ReportRunRepository,
    builder?: ReportBuilderService,
    sender?: typeof sendEmail
  ) {
    this.tenantRepo = tenantRepo ?? new TenantRepository();
    this.definitionRepo = definitionRepo ?? new ReportDefinitionRepository();
    this.runRepo = runRepo ?? new ReportRunRepository();
    this.builder = builder ?? new ReportBuilderService();
    this.sender = sender ?? sendEmail;
  }

  async runDueReports(now: Date = new Date()): Promise<ScheduledReportRunResult> {
    const result: ScheduledReportRunResult = { processed: 0, sent: 0, skippedDuplicate: 0, failed: 0 };
    const tenants = await this.tenantRepo.listAll();

    for (const tenant of tenants) {
      const tenantId = tenant.id!;
      let definitions: ReportDefinitionDocument[] = [];
      try {
        definitions = await this.definitionRepo.listScheduled(tenantId);
      } catch (e) {
        logger.error(`[ScheduledReportService] listScheduled failed for ${tenantId}`, {
          metadata: { error: e },
        });
        continue;
      }

      for (const definition of definitions) {
        const definitionId = (definition as any).id as string | undefined;
        if (!definitionId) continue;
        if (!isReportDue(definition, now)) continue;

        const dedupeKey = scheduledRunDedupeKey(definitionId, now);
        try {
          const already = await this.runRepo.findCompletedByDedupeKey(dedupeKey);
          if (already) {
            result.skippedDuplicate++;
            continue;
          }
        } catch (e) {
          logger.error(`[ScheduledReportService] dedupe lookup failed for ${definitionId}; running anyway`, {
            metadata: { error: e },
          });
        }

        result.processed++;
        await this.runOne(tenantId, definition, definitionId, dedupeKey, now, result);
      }
    }

    return result;
  }

  private async runOne(
    tenantId: string,
    definition: ReportDefinitionDocument,
    definitionId: string,
    dedupeKey: string,
    now: Date,
    result: ScheduledReportRunResult
  ): Promise<void> {
    const recipients = definition.schedule?.recipients ?? [];
    const dateStr = now.toISOString().slice(0, 10);
    try {
      const built = await this.builder.buildReport(tenantId, definition);
      const csv = toCSV(built.columns, built.rows);
      const filename = reportFileName(definition, dateStr);
      const contentBase64 = Buffer.from(csv, "utf-8").toString("base64");
      const subject = `Scheduled Report — ${definition.name} (${dateStr})`;
      const summary =
        definition.type === "early-warning"
          ? `<p>${built.rows.length} student(s) flagged by early-warning checks. Full list attached as CSV.</p>`
          : `<p>Your scheduled <strong>${definition.name}</strong> report is attached as CSV (${built.rows.length} row(s)).</p>`;
      const html = `${summary}<p>Generated by EduPilot on ${dateStr}.</p>`;

      let emailed = 0;
      let failed = 0;
      let lastError: string | null = null;
      for (const to of recipients) {
        try {
          const raw: any = await this.sender(to, subject, html, {
            attachments: [{ filename, content: contentBase64, contentType: "text/csv" }],
          });
          const ok = raw === true || (raw && typeof raw === "object" && raw.success !== false);
          if (ok) emailed++;
          else {
            failed++;
            lastError = stringifyError(raw && typeof raw === "object" ? raw.error : raw) || "Email send failed";
          }
        } catch (e) {
          failed++;
          lastError = stringifyError(e);
        }
      }

      const status = failed === 0 ? "completed" : emailed > 0 ? "partial" : "failed";
      await this.runRepo.record({
        tenantId,
        definitionId,
        definitionName: definition.name,
        type: definition.type,
        status,
        rowCount: built.rows.length,
        dedupeKey,
        recipients,
        emailed,
        failed,
        error: lastError,
        triggeredBy: "schedule",
      });
      result.sent += emailed;
      if (failed > 0) result.failed += failed;
      if (status === "failed") {
        logger.error(`[ScheduledReportService] scheduled report ${definitionId} failed for all recipients`, {
          metadata: { error: lastError },
        });
      }
    } catch (e) {
      const message = stringifyError(e);
      logger.error(`[ScheduledReportService] scheduled report ${definitionId} build failed`, {
        metadata: { error: message },
      });
      try {
        await this.runRepo.record({
          tenantId,
          definitionId,
          definitionName: definition.name,
          type: definition.type,
          status: "failed",
          rowCount: 0,
          dedupeKey,
          recipients,
          emailed: 0,
          failed: recipients.length,
          error: message,
          triggeredBy: "schedule",
        });
      } catch (logError) {
        logger.error("[ScheduledReportService] FAILED to write failed run log", {
          metadata: { error: logError },
        });
      }
      result.failed += Math.max(1, recipients.length);
    }
  }
}

export const scheduledReportService = new ScheduledReportService();
