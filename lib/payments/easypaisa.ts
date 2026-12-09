// lib/payments/easypaisa.ts
// Easypaisa (Easypay merchant services) hosted-checkout integration.
//
// Credentials come ONLY from environment variables — never hardcode a
// store id or hash key, and never invent one for testing (tests use
// clearly-fake values such as "test-store-id").
//
//   EASYPAISA_STORE_ID   — Store ID issued by Easypay on merchant approval
//   EASYPAISA_HASH_KEY   — Hash Key issued with the Store ID (16/24/32 chars:
//                          AES-128/192/256 key length)
//   EASYPAISA_ENV        — "sandbox" (default) or "production"
//   EASYPAISA_ACCOUNT_NUMBER — optional, only when the merchant config
//                          requires direct-settlement account number
//
// Verified against public Easypay documentation / merchant-plugin code
// (Dec 2026):
// - Hosted checkout is a form POST to /easypay/Index.jsf:
//   sandbox https://easypaystg.easypaisa.com.pk/easypay/Index.jsf
//   production https://easypay.easypaisa.com.pk/easypay/Index.jsf
//   with fields storeId, amount, postBackURL, orderRefNum, merchantHashedReq.
// - merchantHashedReq is the AES encryption (base64) of a `key=value&...`
//   map string over amount, autoRedirect, emailAddr, orderRefNum,
//   paymentMethod, postBackURL, storeId, using the Hash Key.
// - Amount is sent with 2 decimals ("5000.00"). postBackURL must be HTTPS
//   in production. Easypay posts the result back to postBackURL.
//
// TO-CONFIRM (verify against the merchant portal's "Guide to Integration"
// before going live — do NOT treat as verified):
// - The AES cipher mode. RaftarPay documents AES-128-ECB; the Easypay
//   WordPress plugin code passes a cipher + IV to openssl_encrypt, which
//   suggests CBC, but the plugin never shows which cipher string it uses.
//   This module uses AES-128-ECB (key length selects 128/192/256) per
//   RaftarPay. If the portal guide says CBC, change encryptEasypaisaHash
//   to use the IV the guide specifies.
// - The exact callback/post-back field names and success code. Easypay
//   posts the result to postBackURL (an `auth_token` parameter is reported
//   in community posts); this module verifies by matching orderRefNum +
//   amount against the stored transaction and accepting an explicit
//   success marker. Confirm the success field/code in the portal guide
//   and tighten verifyEasypaisaCallback if it differs — until then a
//   callback that only carries orderRefNum + amount is treated as
//   UNVERIFIED and the transaction stays pending (see below).

import { createCipheriv, createDecipheriv } from "crypto";

export const EASYPAISA_SANDBOX_CHECKOUT_URL =
  "https://easypaystg.easypaisa.com.pk/easypay/Index.jsf";
export const EASYPAISA_PRODUCTION_CHECKOUT_URL =
  "https://easypay.easypaisa.com.pk/easypay/Index.jsf";

export interface EasypaisaConfig {
  storeId: string | null;
  hashKey: string | null;
  accountNumber: string | null;
  env: "sandbox" | "production";
  /** True only when store id + hash key are both present. */
  configured: boolean;
  /** Names of the env vars that are missing (never the values). */
  missing: string[];
}

export function getEasypaisaConfig(env: NodeJS.ProcessEnv = process.env): EasypaisaConfig {
  const storeId = env.EASYPAISA_STORE_ID || null;
  const hashKey = env.EASYPAISA_HASH_KEY || null;
  const accountNumber = env.EASYPAISA_ACCOUNT_NUMBER || null;
  const missing: string[] = [];
  if (!storeId) missing.push("EASYPAISA_STORE_ID");
  if (!hashKey) missing.push("EASYPAISA_HASH_KEY");
  return {
    storeId,
    hashKey,
    accountNumber,
    env: env.EASYPAISA_ENV === "production" ? "production" : "sandbox",
    configured: missing.length === 0,
    missing,
  };
}

export function getEasypaisaCheckoutUrl(config: Pick<EasypaisaConfig, "env">): string {
  return config.env === "production"
    ? EASYPAISA_PRODUCTION_CHECKOUT_URL
    : EASYPAISA_SANDBOX_CHECKOUT_URL;
}

function aesAlgorithm(hashKey: string): string {
  if (hashKey.length === 16) return "aes-128-ecb";
  if (hashKey.length === 24) return "aes-192-ecb";
  if (hashKey.length === 32) return "aes-256-ecb";
  throw new Error("EASYPAISA_HASH_KEY must be 16, 24 or 32 characters long");
}

/**
 * Encrypt the Easypay parameter map string with the Hash Key and return
 * base64 (the merchantHashedReq value). TO-CONFIRM cipher mode — see
 * header comment. Decrypt helper exists so tests can round-trip.
 */
export function encryptEasypaisaHash(mapString: string, hashKey: string): string {
  const cipher = createCipheriv(aesAlgorithm(hashKey), Buffer.from(hashKey, "utf8"), null);
  return Buffer.concat([cipher.update(mapString, "utf8"), cipher.final()]).toString("base64");
}

export function decryptEasypaisaHash(base64: string, hashKey: string): string {
  const decipher = createDecipheriv(aesAlgorithm(hashKey), Buffer.from(hashKey, "utf8"), null);
  return Buffer.concat([
    decipher.update(Buffer.from(base64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** The `key=value&...` map string that gets encrypted into merchantHashedReq. */
export function buildEasypaisaMapString(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .map((k) => `${k}=${params[k]}`)
    .join("&");
}

export interface EasypaisaCheckoutInput {
  orderRefNum: string;
  /** Amount in whole PKR — sent with 2 decimals. */
  amountRupees: number;
  postBackUrl: string;
  emailAddr?: string;
  /** "MA" (mobile account) by default; "OTC" for over-the-counter voucher. */
  paymentMethod?: string;
  autoRedirect?: string;
}

/** Build the hosted-checkout form fields for an Easypaisa payment. */
export function buildEasypaisaCheckoutFields(
  input: EasypaisaCheckoutInput,
  config: EasypaisaConfig
): Record<string, string> {
  if (!config.configured || !config.storeId || !config.hashKey) {
    throw new Error(
      `Easypaisa is not configured (missing: ${config.missing.join(", ") || "credentials"}). Set the Easypaisa env vars in Vercel.`
    );
  }
  const amount = input.amountRupees.toFixed(2);
  const params: Record<string, string> = {
    amount,
    autoRedirect: input.autoRedirect || "1",
    emailAddr: input.emailAddr || "",
    orderRefNum: input.orderRefNum,
    paymentMethod: input.paymentMethod || "MA",
    postBackURL: input.postBackUrl,
    storeId: config.storeId,
  };
  const merchantHashedReq = encryptEasypaisaHash(buildEasypaisaMapString(params), config.hashKey);
  return {
    storeId: config.storeId,
    amount,
    postBackURL: input.postBackUrl,
    orderRefNum: input.orderRefNum,
    merchantHashedReq,
  };
}

export interface EasypaisaCallbackResult {
  /** The callback matches a real transaction (orderRefNum + amount). */
  valid: boolean;
  /** True only when valid AND the gateway explicitly reports success. */
  success: boolean;
  orderRefNum: string | null;
  amountRupees: number | null;
  /** "unverified" when the callback carries no confirmable success marker. */
  error: string | null;
}

/**
 * Verify an Easypaisa post-back. The caller MUST pass the amount the
 * transaction was initiated for; a mismatch is rejected outright.
 *
 * TO-CONFIRM: the exact success field/code. This accepts the markers
 * reported in public Easypay integrations (status/responseCode "0000" or
 * "success", or an explicit `paymentStatus` of "success"). A callback
 * with no such marker is valid=false/success=false — the transaction
 * stays pending and an admin must confirm it in the Easypay portal.
 * Tighten this to the portal guide's exact field before going live.
 */
export function verifyEasypaisaCallback(
  fields: Record<string, string>,
  expectedAmountRupees: number
): EasypaisaCallbackResult {
  const orderRefNum = fields.orderRefNum || fields.orderId || null;
  if (!orderRefNum) {
    return { valid: false, success: false, orderRefNum: null, amountRupees: null, error: "Missing orderRefNum" };
  }
  const amountRaw = fields.amount || fields.transactionAmount || null;
  const amountRupees = amountRaw !== null ? Number(amountRaw) : null;
  if (amountRupees === null || !Number.isFinite(amountRupees) || Math.abs(amountRupees - expectedAmountRupees) > 0.009) {
    return { valid: false, success: false, orderRefNum, amountRupees, error: "Amount does not match the initiated transaction" };
  }
  const statusMarker = String(
    fields.status || fields.responseCode || fields.paymentStatus || fields.transactionStatus || ""
  ).toLowerCase();
  const success =
    statusMarker === "0000" ||
    statusMarker === "000" ||
    statusMarker === "success" ||
    statusMarker === "successful" ||
    statusMarker === "paid";
  return {
    valid: success,
    success,
    orderRefNum,
    amountRupees,
    error: success ? null : "No confirmable Easypaisa success marker in callback (TO-CONFIRM: verify success field against the Easypay portal guide)",
  };
}
