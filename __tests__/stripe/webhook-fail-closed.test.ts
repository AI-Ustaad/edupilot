/**
 * T3 regression tests — Stripe webhook must fail closed when the webhook
 * secret is not configured.
 *
 * Unlike webhook-lifecycle.test.ts (which mocks "@/lib/stripe"), this file
 * uses the REAL Stripe client so the valid-signature case exercises genuine
 * HMAC verification via `stripe.webhooks.generateTestHeaderString`.
 * Firebase Admin and the subscription/invoice services are mocked so no
 * Firestore write can happen; the missing-secret case asserts exactly that.
 */

const mockActivateSubscription = jest.fn().mockResolvedValue(undefined);
const mockUpdateSubscription = jest.fn().mockResolvedValue(undefined);
const mockCancelSubscription = jest.fn().mockResolvedValue(undefined);
const mockFindByStripeSubscriptionId = jest.fn().mockResolvedValue(null);
const mockFindByStripeCustomerId = jest.fn().mockResolvedValue(null);

const mockWebhookGet = jest.fn().mockResolvedValue({ exists: false });
const mockWebhookSet = jest.fn().mockResolvedValue({});

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(() => ({
      doc: jest.fn(() => ({
        get: mockWebhookGet,
        set: mockWebhookSet,
      })),
    })),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

jest.mock("@/services/subscription.service", () => ({
  SubscriptionService: jest.fn().mockImplementation(() => ({
    activateSubscription: mockActivateSubscription,
    updateSubscription: mockUpdateSubscription,
    cancelSubscription: mockCancelSubscription,
    findByStripeSubscriptionId: mockFindByStripeSubscriptionId,
    findByStripeCustomerId: mockFindByStripeCustomerId,
  })),
}));

jest.mock("@/services/invoice.service", () => ({
  InvoiceService: jest.fn().mockImplementation(() => ({
    createFromStripe: jest.fn().mockResolvedValue({}),
  })),
}));

import { POST } from "@/app/api/v1/stripe/webhook/route";
import { getStripe } from "@/lib/stripe";

// Dummy keys for tests only — never real secrets. The webhook secret here is
// the secret the test itself signs with, so verification is genuine.
const TEST_WEBHOOK_SECRET = "whsec_test_T3_fail_closed_0123456789abcdef";
const TEST_API_KEY = "sk_test_T3dummy00000000000000000000000000";

function signedRequest(eventId: string, secret: string, body?: string) {
  const payload =
    body ??
    JSON.stringify({
      id: eventId,
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_T3",
          customer: "cus_test_T3",
          subscription: "sub_test_T3",
          metadata: { tenantId: "tenant_T3", planTier: "starter" },
        },
      },
    });
  const header = getStripe().webhooks.generateTestHeaderString({
    payload,
    secret,
  });
  return new Request("http://localhost/api/v1/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": header },
    body: payload,
  });
}

describe("T3: Stripe webhook fails closed without STRIPE_WEBHOOK_SECRET", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebhookGet.mockResolvedValue({ exists: false });
    mockWebhookSet.mockResolvedValue({});
    process.env.STRIPE_SECRET_KEY = TEST_API_KEY;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  });

  afterEach(() => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("missing secret → 503 and NO Firestore write, even with a signature header", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const res = await POST(signedRequest("evt_T3_missing_secret", TEST_WEBHOOK_SECRET));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json).toEqual({ error: "Webhook not configured" });

    // Fail-closed means the request never reaches signature verification,
    // the idempotency check, or any business logic.
    expect(mockWebhookGet).not.toHaveBeenCalled();
    expect(mockWebhookSet).not.toHaveBeenCalled();
    expect(mockActivateSubscription).not.toHaveBeenCalled();
    expect(mockUpdateSubscription).not.toHaveBeenCalled();
  });

  it("missing secret and missing header → 503 (secret check runs first)", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const req = new Request("http://localhost/api/v1/stripe/webhook", {
      method: "POST",
      body: JSON.stringify({ id: "evt_T3_missing_both" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
    expect(mockWebhookGet).not.toHaveBeenCalled();
    expect(mockWebhookSet).not.toHaveBeenCalled();
  });

  it("secret set, missing header → 400", async () => {
    const req = new Request("http://localhost/api/v1/stripe/webhook", {
      method: "POST",
      body: JSON.stringify({ id: "evt_T3_missing_header" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("Missing stripe-signature header");
  });

  it("secret set, invalid signature → 400", async () => {
    const req = new Request("http://localhost/api/v1/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1234567890,v1=deadbeef" },
      body: JSON.stringify({ id: "evt_T3_bad_sig" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("Webhook signature verification failed");
  });

  it("secret set, valid signature → 200 and idempotency record written", async () => {
    const eventId = "evt_T3_valid_sig";
    const res = await POST(signedRequest(eventId, TEST_WEBHOOK_SECRET));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ received: true });
    expect(mockActivateSubscription).toHaveBeenCalledWith(
      "tenant_T3",
      "starter",
      undefined,
      expect.objectContaining({ status: "active" })
    );
    expect(mockWebhookSet).toHaveBeenCalledWith(
      expect.objectContaining({ eventId, type: "checkout.session.completed" })
    );
  });

  it("duplicate event id → 200 deduplicated without mutating state", async () => {
    mockWebhookGet.mockResolvedValue({ exists: true });
    const res = await POST(signedRequest("evt_T3_duplicate", TEST_WEBHOOK_SECRET));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ received: true, deduplicated: true });
    expect(mockActivateSubscription).not.toHaveBeenCalled();
    expect(mockUpdateSubscription).not.toHaveBeenCalled();
    expect(mockWebhookSet).not.toHaveBeenCalled();
  });
});

describe("T3: getStripe() is lazy and throws a clear error without STRIPE_SECRET_KEY", () => {
  it("throws a clear error when STRIPE_SECRET_KEY is absent", async () => {
    // lib/stripe caches the client once constructed; this test only asserts
    // the error path is reachable via a fresh module load.
    jest.resetModules();
    delete process.env.STRIPE_SECRET_KEY;
    const fresh = await import("@/lib/stripe");
    expect(() => fresh.getStripe()).toThrow("STRIPE_SECRET_KEY is not configured");
    process.env.STRIPE_SECRET_KEY = TEST_API_KEY;
  });
});
