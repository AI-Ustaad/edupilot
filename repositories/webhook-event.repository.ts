import { BaseRepository } from "./base.repository";
import type {
  IWebhookEventRepository,
  WebhookEventRecord,
} from "@/interfaces/IWebhookEventRepository";

export class WebhookEventRepository
  extends BaseRepository<WebhookEventRecord>
  implements IWebhookEventRepository
{
  constructor() {
    super("webhook_events");
  }

  async exists(eventId: string): Promise<boolean> {
    const doc = await this.db.collection(this.collectionName).doc(eventId).get();
    return doc.exists;
  }

  async markProcessed(event: WebhookEventRecord): Promise<void> {
    await this.db.collection(this.collectionName).doc(event.eventId).set({
      eventId: event.eventId,
      type: event.type,
      processedAt: event.processedAt,
      livemode: event.livemode,
    });
  }
}
