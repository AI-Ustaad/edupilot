// lib/payments/gateway-config.ts
// Gateway availability for the admin config page and the parent Pay flow.
// This returns ONLY booleans and env-var names — secret VALUES are never
// exposed through it (the admin page shows "Configured" / "Missing", the
// parent page only sees enabled + configured).

import { getJazzCashConfig, getJazzCashCheckoutUrl } from "./jazzcash";
import { getEasypaisaConfig, getEasypaisaCheckoutUrl } from "./easypaisa";
import type { PaymentGateway } from "@/documents/PaymentTransactionDocument";

export interface GatewayStatus {
  gateway: PaymentGateway;
  /** Admin toggle (payment_config doc). */
  enabled: boolean;
  /** All required env vars present. */
  configured: boolean;
  env: "sandbox" | "production";
  /** Missing env var NAMES only — never values. */
  missingEnvVars: string[];
  checkoutUrl: string;
}

export interface GatewayAvailability {
  jazzcash: GatewayStatus;
  easypaisa: GatewayStatus;
  /** At least one gateway is both enabled and configured. */
  anyAvailable: boolean;
}

export function getGatewayAvailability(opts?: {
  jazzcashEnabled?: boolean;
  easypaisaEnabled?: boolean;
  env?: NodeJS.ProcessEnv;
}): GatewayAvailability {
  const env = opts?.env ?? process.env;
  const jc = getJazzCashConfig(env);
  const ep = getEasypaisaConfig(env);
  const jazzcash: GatewayStatus = {
    gateway: "jazzcash",
    enabled: opts?.jazzcashEnabled ?? false,
    configured: jc.configured,
    env: jc.env,
    missingEnvVars: jc.missing,
    checkoutUrl: getJazzCashCheckoutUrl(jc),
  };
  const easypaisa: GatewayStatus = {
    gateway: "easypaisa",
    enabled: opts?.easypaisaEnabled ?? false,
    configured: ep.configured,
    env: ep.env,
    missingEnvVars: ep.missing,
    checkoutUrl: getEasypaisaCheckoutUrl(ep),
  };
  return {
    jazzcash,
    easypaisa,
    anyAvailable:
      (jazzcash.enabled && jazzcash.configured) || (easypaisa.enabled && easypaisa.configured),
  };
}

/** Callback (return/post-back) URL for a gateway — same origin as the app. */
export function getGatewayCallbackUrl(gateway: PaymentGateway, env: NodeJS.ProcessEnv = process.env): string {
  const base = env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/api/v1/payments/callback/${gateway}`;
}
