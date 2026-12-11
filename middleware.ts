import { NextRequest, NextResponse } from "next/server";
import { verifyEdgeSession } from "./lib/auth/edge-session";
import { checkRouteRole } from "./lib/auth/rbac-guard";
import { isRouteDeniedForRole } from "./lib/auth/route-access";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/signup",
  "/callback",
  "/onboarding",
  "/admissions",
  "/api/auth/login",
  "/api/auth/parent-login",
  "/api/v1/auth/login",
  "/api/v1/auth/parent-login",
  "/api/v1/auth/session",
  "/api/v1/auth/logout",
  "/api/v1/admissions/public/config",
  "/api/v1/admissions/public/applications",
  "/api/v1/stripe/webhook",
  "/api/webhooks/qstash",
  "/api/health",
];

const PUBLIC_PREFIXES = [
  "/_next",
  "/api/auth/login",
  "/api/auth/register-user",
  "/api/auth/parent-login",
  "/api/v1/auth/login",
  "/api/v1/auth/parent-login",
  "/api/v1/auth/session",
  "/api/v1/auth/logout",
  "/api/v1/admissions/public/",
];

/**
 * Dedicated machine-to-machine endpoints (cron schedules, background workers).
 *
 * These endpoints authenticate via machine secrets/signatures directly
 * in their route handlers and do NOT use browser session cookies.
 *
 * IMPORTANT: These paths are not public application endpoints. The
 * middleware simply does not require a browser Firebase session for them.
 */
const MACHINE_PATHS = [
  "/api/v1/cron/fee-reminder",
  "/api/v1/jobs/attendance-report",
  "/api/v1/jobs/fee-reminder",
  "/api/v1/jobs/events",
];

function unauthenticated(req: NextRequest, pathname: string) {
  // API consumers get a JSON 401; page navigations get a login redirect.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 }
    );
  }

  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("redirect", pathname);
  return NextResponse.redirect(loginUrl);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    MACHINE_PATHS.includes(pathname) ||
    pathname.startsWith("/_next") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  let token = req.cookies.get("session")?.value;
  if (!token) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    }
  }

  // SECURITY FIX: verify the session JWT's signature and claims
  // at the Edge instead of trusting cookie presence alone. Accepts both
  // Firebase session cookies and ID tokens (Bearer auth).
  const session = await verifyEdgeSession(token);

  if (!session) {
    return unauthenticated(req, pathname);
  }

  // Path-level RBAC enforcement at Edge
  const { allowed } = checkRouteRole(pathname, session.role);
  if (!allowed) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { success: false, error: "FORBIDDEN", message: "Insufficient role permissions" },
        { status: 403 }
      );
    }

    // Batch 3 item 6: non-staff roles (parent/student/guest) on staff
    // surfaces are denied identically by the protected layout (Access
    // Denied + dashboard link + logout, children never render). The old
    // redirect here fired before the layout for most /admin/* paths, so
    // /admin/parents bounced via /dashboard?error=unauthorized while the
    // exempted /admin/school-setup showed the clean denial. Let the
    // request through to the layout instead; staff roles keep the
    // redirect + dashboard error banner.
    if (isRouteDeniedForRole(session.role || "guest", pathname)) {
      return NextResponse.next();
    }

    const redirectUrl = new URL("/dashboard", req.url);
    redirectUrl.searchParams.set("error", "unauthorized");
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
