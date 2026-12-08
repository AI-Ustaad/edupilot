export const dynamic = 'force-dynamic';
import { FeeReminderService } from '@/services/fee-reminder.service';
import { PaymentReminderService } from '@/services/payment-reminder.service';
import { logger } from '@/lib/logger/logger';
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";

export async function GET(req: Request) {
  // Security – verify cron secret
  const authHeader = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return createErrorResponse(401, "Unauthorized");
  }

  try {
    const result = await new FeeReminderService().sendReminders();
    // Feature #3: instalment due + overdue reminders ride the same daily job.
    const instalments = await new PaymentReminderService().sendReminders().catch((e) => ({
      processed: 0, sent: 0, failed: 0, noEmail: 0, smsSkipped: 0, whatsappSkipped: 0,
      error: e?.message || "Instalment reminders failed",
    }));
    return createSuccessResponse({ ...result, instalments });
  } catch (error: any) {
    logger.error('Fee reminder job failed:', { metadata: { error } });
    return createErrorResponse(500, error.message);
  }
}
