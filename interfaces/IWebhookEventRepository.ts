// interfaces/IWebhookEventRepository.ts
// T11: Stripe webhook idempotency records live here, not in the route.
// The `webhook_events` collection stores one document per Stripe event id.
export interface WebhookEventRecord {
  eventId: string;
  type: string;
  processedAt: string;
  livemode: boolean;
}

export interface IWebhookEventRepository {
  exists(eventId: string): Promise<boolean>;
  markProcessed(event: WebhookEventRecord): Promise<void>;
}
