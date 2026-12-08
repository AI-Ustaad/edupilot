// lib/payments/jazzcash.ts
// JazzCash hosted-checkout (page redirection) integration.
//
// Credentials come ONLY from environment variables — never hardcode a
// merchant id, password or salt, and never invent one for testing (tests
// use clearly-fake values such as "test-merchant-id").
//
//   JAZZCASH_MERCHANT_ID  — merchant ID from the JazzCash merchant portal
//   JAZZCASH_PASSWORD     — API password (NOT the portal login password)
//   JAZZCASH_INTEGRITY_SALT — secret used to sign requests/responses
//   JAZZCASH_ENV          — "sandbox" (default) or "production"
//
// Verified against public JazzCash documentation / community integrations
// (Dec 2026):
// - Signature: HMAC-SHA256 over the alphabetically sorted, non-empty
//   `pp_*` field VALUES joined with "&", with the Integrity Salt
//   prepended as `salt&values`; the salt is also the HMAC key.
//   `pp_SecureHash` itself is excluded. Amount is in PAISA (Rs 500 ->
//   "50000"). Success response code is pp_ResponseCode "000".
// - Sandbox domain: sandbox.jazzcash.com.pk (credentials are issued at
//   https://sandbox.jazzcash.com.pk).
//
// TO-CONFIRM (verify against the merchant portal's "Guide to Integration"
// before going live — do NOT treat as verified):
// - The exact hosted-checkout endpoint path. This module uses the path
//   most commonly documented in public integrations,
//   /CustomerPortal/transactionmanagement/merchantform, for both
//   sandbox and production. If the portal guide shows a different path,
//   change ONLY the URL constants below.
// - That pp_ResponseCode "000" is the only success code for the
//   merchant's account type (some guides list "000" only; confirm).

import { createHmac } from "crypto";

export const JAZZCASH_SANDBOX_CHECKOUT_URL =
  "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform";
// TO-CONFIRM: production hosted-checkout path — see header comment.
export const JAZZCASH_PRODUCTION_CHECKOUT_URL =
  "https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform";

export interface JazzCashConfig {
  merchantId: string | null;
  password: string | null;
  integritySalt: string | null;
  env: "sandbox" | "production";
  /** True only when merchant id + password + salt are all present. */
  configured: boolean;
  /** Names of the env vars that are missing (never the values). */
  missing: string[];
}

export function getJazzCashConfig(env: NodeJS.ProcessEnv = process.env): JazzCashConfig {
  const merchantId = env.JAZZCASH_MERCHANT_ID || null;
  const password = env.JAZZCASH_PASSWORD || null;
  const integritySalt = env.JAZZCASH_INTEGRITY_SALT || null;
  const missing: string[] = [];
  if (!merchantId) missing.push("JAZZCASH_MERCHANT_ID");
  if (!password) missing.push("JAZZCASH_PASSWORD");
  if (!integritySalt) missing.push("JAZZCASH_INTEGRITY_SALT");
  return {
    merchantId,
    password,
    integritySalt,
    env: env.JAZZCASH_ENV === "production" ? "production" : "sandbox",
    configured: missing.length === 0,
    missing,
  };
}

export function getJazzCashCheckoutUrl(config: Pick<JazzCashConfig, "env">): string {
  return config.env === "production"
    ? JAZZCASH_PRODUCTION_CHECKOUT_URL
    : JAZZCASH_SANDBOX_CHECKOUT_URL;
}

/**
 * JazzCash secure hash: sort the pp_* keys alphabetically, drop empty
 * values and pp_SecureHash, join VALUES with "&", prepend the salt, and
 * HMAC-SHA256 with the salt as key. Returns UPPERCASE hex (the portal
 * examples use uppercase; verification normalises case).
 */
export function jazzCashSecureHash(
  fields: Record<string, string>,
  integritySalt: string
): string {
  const keys = Object.keys(fields)
    .filter((k) => k !== "pp_SecureHash" && fields[k] !== "" && fields[k] !== undefined && fields[k] !== null)
    .sort();
  const message = `${integritySalt}&${keys.map((k) => fields[k]).join("&")}`;
  return createHmac("sha256", integritySalt).update(message).digest("hex").toUpperCase();
}

export interface JazzCashCheckoutInput {
  txnRefNo: string;
  /** Amount in whole PKR — converted to paisa here. */
  amountRupees: number;
  returnUrl: string;
  billReference?: string;
  description?: string;
  language?: string;
}

/**
 * Build the signed hosted-checkout form fields for a payment. The parent
 * is POSTed to the JazzCash checkout URL with these fields; JazzCash
 * returns the parent to `returnUrl` with the result fields.
 */
export function buildJazzCashCheckoutFields(
  input: JazzCashCheckoutInput,
  config: JazzCashConfig,
  now: Date = new Date()
): Record<string, string> {
  if (!config.configured || !config.merchantId || !config.password || !config.integritySalt) {
    throw new Error(
      `JazzCash is not configured (missing: ${config.missing.join(", ") || "credentials"}). Set the JazzCash env vars in Vercel.`
    );
  }
  const amountPaisa = String(Math.round(input.amountRupees * 100));
  const pad = (n: number) => String(n).padStart(2, "0");
  const txnDateTime = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const expiryDateTime = new Date(now.getTime() + 60 * 60 * 1000);
  const txnExpiryDateTime = `${expiryDateTime.getFullYear()}${pad(expiryDateTime.getMonth() + 1)}${pad(expiryDateTime.getDate())}${pad(expiryDateTime.getHours())}${pad(expiryDateTime.getMinutes())}${pad(expiryDateTime.getSeconds())}`;
  const fields: Record<string, string> = {
    pp_Version: "1.1",
    pp_TxnType: "MWALLET",
    pp_Language: input.language || "EN",
    pp_MerchantID: config.merchantId,
    pp_Password: config.password,
    pp_TxnRefNo: input.txnRefNo,
    pp_Amount: amountPaisa,
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: txnDateTime,
    pp_TxnExpiryDateTime: txnExpiryDateTime,
    pp_BillReference: input.billReference || input.txnRefNo,
    pp_Description: input.description || "School fee payment",
    pp_ReturnURL: input.returnUrl,
  };
  fields.pp_SecureHash = jazzCashSecureHash(fields, config.integritySalt);
  return fields;
}

export interface JazzCashCallbackResult {
  valid: boolean;
  /** True only when the hash verifies AND pp_ResponseCode is "000". */
  success: boolean;
  txnRefNo: string | null;
  amountPaisa: number | null;
  responseCode: string | null;
  responseMessage: string | null;
  error: string | null;
}

/** Verify a JazzCash return/callback payload. NEVER trust it unverified. */
export function verifyJazzCashCallback(
  fields: Record<string, string>,
  config: JazzCashConfig
): JazzCashCallbackResult {
  const received = fields.pp_SecureHash || "";
  if (!config.integritySalt) {
    return { valid: false, success: false, txnRefNo: fields.pp_TxnRefNo || null, amountPaisa: null, responseCode: fields.pp_ResponseCode || null, responseMessage: fields.pp_ResponseMessage || null, error: "JazzCash integrity salt is not configured" };
  }
  if (!received) {
    return { valid: false, success: false, txnRefNo: fields.pp_TxnRefNo || null, amountPaisa: null, responseCode: fields.pp_ResponseCode || null, responseMessage: fields.pp_ResponseMessage || null, error: "Missing pp_SecureHash" };
  }
  const expected = jazzCashSecureHash(fields, config.integritySalt);
  const valid = received.toUpperCase() === expected.toUpperCase();
  const responseCode = fields.pp_ResponseCode || null;
  const amountPaisa = fields.pp_Amount ? Number(fields.pp_Amount) : null;
  return {
    valid,
    success: valid && responseCode === "000",
    txnRefNo: fields.pp_TxnRefNo || null,
    amountPaisa: Number.isFinite(amountPaisa) ? amountPaisa : null,
    responseCode,
    responseMessage: fields.pp_ResponseMessage || null,
    error: valid ? null : "pp_SecureHash verification failed",
  };
}
