// GET /api/v1/jobs/scheduled-reports — daily cron for scheduled reports
// (Top 10 #10). CRON_SECRET-guarded, same as the fee-reminder and
// attendance-report jobs. Vercel runs it daily at 06:00 UTC
// (vercel.json). No AI quota is used anywhere in this job.
export const dynamic = 'force-dynamic';
import { ScheduledReportService } from '@/services/scheduled-report.service';
import { logger } from '@/lib/logger/logger';
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";

export async function GET(req: Request) {
  // Security – verify cron secret
  const authHeader = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return createErrorResponse(401, "Unauthorized");
  }

  try {
    const result = await new ScheduledReportService().runDueReports();
    return createSuccessResponse(result);
  } catch (error: any) {
    logger.error('Scheduled reports job failed:', { metadata: { error } });
    return createErrorResponse(500, error.message);
  }
}
