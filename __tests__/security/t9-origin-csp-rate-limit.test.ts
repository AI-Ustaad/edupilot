// __tests__/security/t9-origin-csp-rate-limit.test.ts
// T9 — security headers (CSP report-only), CSRF origin check, rate limits.
// Regression tests written BEFORE the fix (protocol: test first).
import { withOriginCheck, ORIGIN_CHECK_EXEMPT_PATHS } from "@/route-helpers/withOriginCheck";
import { withErrorHandler } from "@/route-helpers/withErrorHandler";
import { withRateLimit } from "@/route-helpers/withRateLimit";

const rateBuckets: Record<string, number> = {};

jest.mock("@upstash/redis", () => ({
  Redis: jest.fn().mockImplementation(() => ({})),
}));

jest.mock("@upstash/ratelimit", () => {
  const MockRatelimit: any = jest.fn().mockImplementation(() => ({
    limit: jest.fn().mockImplementation(async (identifier: string) => {
      rateBuckets[identifier] = (rateBuckets[identifier] || 0) + 1;
      const limit = 5;
      const success = rateBuckets[identifier] <= limit;
      return {
        success,
        limit,
        remaining: Math.max(0, limit - rateBuckets[identifier]),
        reset: Date.now() + 60000,
      };
    }),
  }));
  MockRatelimit.slidingWindow = jest.fn().mockReturnValue({});
  return { Ratelimit: MockRatelimit };
});

function postReq(url: string, headers: Record<string, string> = {}) {
  return new Request(url, { method: "POST", headers });
}

const okHandler = jest.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

describe("T9 — withOriginCheck (CSRF posture)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects a cross-origin POST carrying a session cookie with 403", async () => {
    const res = await withOriginCheck(okHandler)(
      postReq("http://localhost:3000/api/v1/students", {
        Origin: "https://evil.example",
        Cookie: "session=abc123",
      }),
      {}
    );
    expect(res.status).toBe(403);
    expect(okHandler).not.toHaveBeenCalled();
  });

  it("rejects a cross-origin POST identified only by Referer", async () => {
    const res = await withOriginCheck(okHandler)(
      postReq("http://localhost:3000/api/v1/students", {
        Referer: "https://evil.example/attack",
        Cookie: "session=abc123",
      }),
      {}
    );
    expect(res.status).toBe(403);
    expect(okHandler).not.toHaveBeenCalled();
  });

  it("allows a same-origin POST", async () => {
    const res = await withOriginCheck(okHandler)(
      postReq("http://localhost:3000/api/v1/students", {
        Origin: "http://localhost:3000",
        Cookie: "session=abc123",
      }),
      {}
    );
    expect(res.status).toBe(200);
    expect(okHandler).toHaveBeenCalledTimes(1);
  });

  it("allows a POST with no Origin/Referer (same-origin fetch, server-to-server, curl)", async () => {
    const res = await withOriginCheck(okHandler)(
      postReq("http://localhost:3000/api/v1/students", { Cookie: "session=abc123" }),
      {}
    );
    expect(res.status).toBe(200);
    expect(okHandler).toHaveBeenCalledTimes(1);
  });

  it("does not check GET requests", async () => {
    const res = await withOriginCheck(okHandler)(
      new Request("http://localhost:3000/api/v1/students", {
        headers: { Origin: "https://evil.example" },
      }),
      {}
    );
    expect(res.status).toBe(200);
    expect(okHandler).toHaveBeenCalledTimes(1);
  });

  it("exempts signed webhooks and payment callbacks even with a foreign Origin", async () => {
    expect(ORIGIN_CHECK_EXEMPT_PATHS).toContain("/api/v1/stripe/webhook");
    expect(ORIGIN_CHECK_EXEMPT_PATHS).toContain("/api/webhooks/qstash");
    for (const path of [
      "/api/v1/stripe/webhook",
      "/api/v1/payments/callback/jazzcash",
      "/api/v1/payments/callback/easypaisa",
      "/api/webhooks/qstash",
      "/api/v1/cron/fee-reminder",
    ]) {
      jest.clearAllMocks();
      const res = await withOriginCheck(okHandler)(
        postReq(`http://localhost:3000${path}`, { Origin: "https://evil.example" }),
        {}
      );
      expect(res.status).toBe(200);
      expect(okHandler).toHaveBeenCalledTimes(1);
    }
  });
});

describe("T9 — withErrorHandler enforces the origin check on mutations", () => {
  it("blocks a cross-origin POST before the inner handler runs", async () => {
    const inner = jest.fn(async () => new Response("ok", { status: 200 }));
    const res = await withErrorHandler(inner)(
      postReq("http://localhost:3000/api/v1/students", { Origin: "https://evil.example" }),
      {}
    );
    expect(res.status).toBe(403);
    expect(inner).not.toHaveBeenCalled();
  });

  it("lets a same-origin POST through withErrorHandler", async () => {
    const inner = jest.fn(async () => new Response("ok", { status: 200 }));
    const res = await withErrorHandler(inner)(
      postReq("http://localhost:3000/api/v1/students", { Origin: "http://localhost:3000" }),
      {}
    );
    expect(res.status).toBe(200);
    expect(inner).toHaveBeenCalledTimes(1);
  });
});

describe("T9 — CSP report-only header (next.config.js)", () => {
  it("sets Content-Security-Policy-Report-Only (not an enforcing CSP yet)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nextConfigExport = require("../../next.config.js");
    const resolvedConfig =
      typeof nextConfigExport === "function"
        ? await nextConfigExport("phase-production-build", {})
        : await nextConfigExport;
    const customHeaders = await resolvedConfig.headers();
    const allRoutesRule = customHeaders.find((h: any) => h.source === "/(.*)");
    expect(allRoutesRule).toBeDefined();
    const headers = allRoutesRule.headers as Array<{ key: string; value: string }>;
    const csp = headers.find((h) => h.key === "Content-Security-Policy-Report-Only");
    expect(csp).toBeDefined();
    const value = csp?.value ?? "";
    expect(value).toContain("report-uri");
    // Sources actually used by the app.
    expect(value).toContain("firestore.googleapis.com");
    expect(value).toContain("firebasestorage.googleapis.com");
    expect(value).toContain("js.stripe.com");
    expect(value).toContain("sentry.io");
    expect(value).toContain("fonts.googleapis.com");
    expect(value).toContain("jazzcash.com.pk");
    expect(value).toContain("easypaisa.com.pk");
    expect(value).toContain("frame-ancestors 'none'");
    // Report-Only first: no enforcing CSP header yet.
    expect(headers.find((h) => h.key === "Content-Security-Policy")).toBeUndefined();
  });

  it("keeps Permissions-Policy with camera/mic/geolocation off (none are used)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nextConfigExport = require("../../next.config.js");
    const resolvedConfig =
      typeof nextConfigExport === "function"
        ? await nextConfigExport("phase-production-build", {})
        : await nextConfigExport;
    const customHeaders = await resolvedConfig.headers();
    const allRoutesRule = customHeaders.find((h: any) => h.source === "/(.*)");
    const headers = allRoutesRule.headers as Array<{ key: string; value: string }>;
    const pp = headers.find((h) => h.key === "Permissions-Policy");
    expect(pp?.value).toBe("camera=(), microphone=(), geolocation=()");
  });
});

describe("T9 — withRateLimit returns 429 after the configured burst", () => {
  beforeEach(() => {
    for (const key of Object.keys(rateBuckets)) delete rateBuckets[key];
    process.env.UPSTASH_REDIS_REST_URL = "https://mock-redis.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
  });

  it("429s the 6th request from the same IP on a 5/min limiter", async () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { standardRateLimit } = require("@/lib/ratelimit");
    expect(standardRateLimit).not.toBeNull();
    const handler = jest.fn(async () => new Response("ok", { status: 200 }));
    const wrapped = withRateLimit(standardRateLimit)(handler);
    const headers = { "x-forwarded-for": "203.0.113.9" };
    for (let i = 0; i < 5; i++) {
      const res = await wrapped(postReq("http://localhost:3000/api/v1/test", headers), {});
      expect(res.status).toBe(200);
    }
    const blocked = await wrapped(postReq("http://localhost:3000/api/v1/test", headers), {});
    expect(blocked.status).toBe(429);
    expect(handler).toHaveBeenCalledTimes(5);
  });
});
