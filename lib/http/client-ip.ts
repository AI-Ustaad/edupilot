// lib/http/client-ip.ts
// B20 — the real client IP behind the Vercel proxy.
//
// Vercel terminates TLS at its edge and forwards the request to the
// serverless function, so the socket address is always a Vercel/proxy
// address. The real client IP arrives in the forwarding headers:
// `x-forwarded-for` lists the client first, then each proxy in the chain.
// `x-real-ip` is the fallback set by some proxies. The same header order
// is already used by lib/ratelimit.ts for login rate limiting.

const IPV4_RE =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_RE = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;

function isValidIp(value: string): boolean {
  return IPV4_RE.test(value) || IPV6_RE.test(value);
}

/**
 * 10 Dec 2026 re-audit #47: some proxy hops append the source port to a
 * forwarding entry ("203.0.113.7:51234", "[2001:db8::1]:443"). The port
 * is not part of the address — strip it so the entry validates instead of
 * falling through to "unknown".
 */
function stripPort(value: string): string {
  const bracketed = value.match(/^\[(.+)\]:\d+$/);
  if (bracketed) return bracketed[1];
  const ipv4WithPort = value.match(/^(\d+\.\d+\.\d+\.\d+):\d+$/);
  if (ipv4WithPort) return ipv4WithPort[1];
  return value;
}

/**
 * Returns the real client IP for a request received behind a proxy
 * (Vercel). Prefers the first entry of `x-forwarded-for`, falls back to
 * `x-real-ip`. Never echoes an unvalidated header value: a missing,
 * empty, or malformed value yields "unknown" instead of a loopback or
 * garbage string.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      const ip = stripPort(first);
      if (isValidIp(ip)) return ip;
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    const ip = stripPort(realIp);
    if (isValidIp(ip)) return ip;
  }
  return "unknown";
}
