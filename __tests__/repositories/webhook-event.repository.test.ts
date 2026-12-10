// T11: WebhookEventRepository owns the `webhook_events` idempotency records.
import { WebhookEventRepository } from "@/repositories/webhook-event.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("WebhookEventRepository [T11]", () => {
  let repo: WebhookEventRepository;
  let mockCollection: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    const adminDb = require("@/lib/firebase-admin").adminDb;
    mockCollection = adminDb.collection as jest.Mock;
    repo = new WebhookEventRepository();
  });

  it("exists returns true when the event document is present", async () => {
    const mockGet = jest.fn().mockResolvedValue({ exists: true });
    mockCollection.mockReturnValue({ doc: jest.fn(() => ({ get: mockGet })) });

    await expect(repo.exists("evt_1")).resolves.toBe(true);
    expect(mockCollection).toHaveBeenCalledWith("webhook_events");
  });

  it("exists returns false when the event document is absent", async () => {
    const mockGet = jest.fn().mockResolvedValue({ exists: false });
    mockCollection.mockReturnValue({ doc: jest.fn(() => ({ get: mockGet })) });

    await expect(repo.exists("evt_2")).resolves.toBe(false);
  });

  it("markProcessed writes the event under its own id", async () => {
    const mockSet = jest.fn().mockResolvedValue(undefined);
    const mockDoc = jest.fn(() => ({ set: mockSet }));
    mockCollection.mockReturnValue({ doc: mockDoc });

    await repo.markProcessed({
      eventId: "evt_3",
      type: "checkout.session.completed",
      processedAt: "2026-12-09T00:00:00.000Z",
      livemode: false,
    });

    expect(mockDoc).toHaveBeenCalledWith("evt_3");
    expect(mockSet).toHaveBeenCalledWith({
      eventId: "evt_3",
      type: "checkout.session.completed",
      processedAt: "2026-12-09T00:00:00.000Z",
      livemode: false,
    });
  });
});
