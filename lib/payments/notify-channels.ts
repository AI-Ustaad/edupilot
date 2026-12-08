// lib/payments/notify-channels.ts
// SMS / WhatsApp reminder channels — STUBBED, not built (feature #3
// scope: email reminders only, via the #2 ParentAlertService).
//
// These exist so the reminder service has one place to call when the
// paid channels are added later, and so the admin page can honestly
// report them as "Not connected". They never send anything, never throw,
// and never block the email reminder that already went out.
//
// When SMS/WhatsApp are funded (post-sales, per the #2 order): replace
// these stubs with the real provider calls, keep the same return shape,
// and flip the flags in docs/online-fee-payments.md.

export interface ChannelResult {
  channel: "sms" | "whatsapp";
  sent: boolean;
  reason: string;
}

export async function sendSmsReminder(_to: string, _message: string): Promise<ChannelResult> {
  return { channel: "sms", sent: false, reason: "SMS provider not connected (stub — deferred until after sales)" };
}

export async function sendWhatsAppReminder(_to: string, _message: string): Promise<ChannelResult> {
  return { channel: "whatsapp", sent: false, reason: "WhatsApp provider not connected (stub — deferred until after sales)" };
}
