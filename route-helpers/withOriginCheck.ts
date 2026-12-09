// route-helpers/withOriginCheck.ts
// T9 — CSRF defence for cookie-authenticated mutations.
//
// The session cookie is SameSite=Lax, which does not stop every cross-site
// POST (e.g. a same-site subdomain, or a Lax bypass). Every non-GET request
// under /api/v1/** must therefore prove it came from the app itself.
//
// Rule (decided from the codebase's actual clients):
// - Only non-GET/HEAD/OPTIONS requests are checked (reads are safe).
// - A request with NO Origin and NO Referer is ALLOWED: the app's own
//   same-origin fetch/axios calls, server-to-server calls, curl and the
//   existing test clients send no Origin. Browsers ALWAYS send Origin on a
//   credentialed cross-origin POST, so allowing a missing header does not
//   weaken the browser CSRF defence — the attack the check stops is a
//   browser form/fetch POST from an evil origin, which always carries one.
// - An Origin/Referer that is present must match an allowed origin: the
//   origin of req.url itself (same-origin by definition) or one of
//   NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_BASE_URL (comma-separated supported).
// - Signed machine-to-machine endpoints are EXEMPT (they authenticate by
//   signature/secret, not by the session cookie): Stripe webhook,
//   JazzCash/Easypaisa callbacks, QStash webhook, cron endpoints.
import { NextResponse } from "next/server";
import { logger } from "@/lib/logger/logger";

export const ORIGIN_CHECK_EXEMPT_PATHS: string[] = [
  "/api/v1/stripe/webhook",
  "/api/v1/payments/callback/jazzcash",
  "/api/v1/payments/callback/easypaisa",
  "/api/webhooks/qstash",
];

export const ORIGIN_CHECK_EXEMPT_PREFIXES: string[] = [
  "/api/v1/payments/callback/",
  "/api/v1/cron/",
  "/api/v1/jobs/",
];

export function isOriginCheckExempt(pathname: string): boolean {
  if (ORIGIN_CHECK_EXEMPT_PATHS.includes(pathname)) return true;
  return ORIGIN_CHECK_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function parseAllowedOrigins(): string[] {
  const origins: string[] = [];
  for (const raw of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_BASE_URL]) {
    if (!raw) continue;
    for (const part of raw.split(",")) {
      const trimmed = part.trim().replace(/\/$/, "");
      if (trimmed) origins.push(trimmed);
    }
  }
  return origins;
}

/** Allowed origins for this request: the request's own origin + configured app URLs. */
export function resolveAllowedOrigins(req: Request): string[] {
  const allowed = parseAllowedOrigins();
  try {
    allowed.push(new URL(req.url).origin);
  } catch {
    // req.url is always absolute in Next.js route handlers; ignore parse errors.
  }
  return [...new Set(allowed)];
}

function originOf(headerValue: string | null): string | null {
  if (!headerValue) return null;
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

/**
 * Returns a 403 response when a mutating request carries a foreign Origin
 * (or Referer), or null when the request may proceed.
 */
export function checkOrigin(req: Request): NextResponse | null {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;

  let pathname = "";
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    pathname = "";
  }
  if (isOriginCheckExempt(pathname)) return null;

  const origin = originOf(req.headers.get("origin"));
  const referer = originOf(req.headers.get("referer"));
  // No Origin and no Referer: same-origin fetch, server-to-server, curl,
  // and non-browser clients the app already serves. Allowed (see header).
  if (!origin && !referer) return null;

  const allowed = resolveAllowedOrigins(req);
  if ((origin && allowed.includes(origin)) || (referer && allowed.includes(referer))) {
    return null;
  }

  logger.warn("CSRF_ORIGIN_REJECTED", {
    metadata: {
      method,
      path: pathname,
      origin: origin ?? referer ?? "unknown",
    },
  });
  return NextResponse.json(
    { success: false, error: "Forbidden origin" },
    { status: 403 }
  );
}

export function withOriginCheck(handler: Function) {
  return async (req?: Request, context: any = {}) => {
    // No request object (e.g. a test calling the handler with zero args):
    // nothing to check — pass through to the handler, as before.
    if (!req || typeof req.headers?.get !== "function") return handler(req, context);
    const rejected = checkOrigin(req);
    if (rejected) return rejected;
    return handler(req, context);
  };
}
