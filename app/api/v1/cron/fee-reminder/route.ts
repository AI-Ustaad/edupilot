export const dynamic = 'force-dynamic';
import { withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { FeeReminderService } from "@/services/fee-reminder.service";
import { PaymentReminderService } from "@/services/payment-reminder.service";

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return createErrorResponse(401, "Unauthorized");
    }

    const service = new FeeReminderService();
    const result = await service.sendReminders();

    // Feature #3: instalment due + overdue reminders ride the same daily
    // job (email only, deduped per instalment — see payment-reminder.service).
    const instalments = await new PaymentReminderService().sendReminders().catch((e) => ({
      processed: 0, sent: 0, failed: 0, noEmail: 0, smsSkipped: 0, whatsappSkipped: 0,
      error: e?.message || "Instalment reminders failed",
    }));

    return createSuccessResponse({ ...result, instalments });
  } catch (error: any) {
    return createErrorResponse(500, error.message || "Cron failed");
  }
}
