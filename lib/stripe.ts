import Stripe from "stripe";

let cachedStripe: Stripe | null = null;

/**
 * Lazily creates (and caches) the Stripe client. Throws a clear error if
 * STRIPE_SECRET_KEY is absent when the client is actually used, instead of
 * failing at module import time.
 */
export function getStripe(): Stripe {
  if (!cachedStripe) {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) {
      throw new Error("STRIPE_SECRET_KEY is not configured");
    }
    cachedStripe = new Stripe(secretKey, {
      apiVersion: "2023-10-16",
    });
  }
  return cachedStripe;
}

/**
 * Backwards-compatible lazy `stripe` export. Existing call sites
 * (`stripe.checkout...`, `stripe.webhooks...`) keep working, but the client
 * is only constructed on first property access — never at import time.
 */
export const stripe: Stripe = new Proxy({} as Stripe, {
  get(_target, prop) {
    return (getStripe() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

// Re-export plans from the single source of truth
export { PLANS, SUBSCRIPTION_PLANS, getStripePriceId, getPlanByPriceId } from "@/lib/config/subscription-plans";
export type { PlanTier, Plan, PlanLimits } from "@/lib/config/subscription-plans";
