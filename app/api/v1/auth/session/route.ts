export const dynamic = 'force-dynamic';
import { NextResponse } from "next/server";
import { SessionService } from "@/services/session.service";
import { adminAuth } from "@/lib/firebase-admin";
import { logger } from "@/lib/logger/logger";
import { getSessionUser } from "@/lib/auth/auth-server";
import { getClientIp } from "@/lib/http/client-ip";
import { authRateLimit } from "@/lib/ratelimit";
import { withOriginCheck, withRateLimit } from "@/route-helpers";
import { AuditService } from "@/services/AuditService";
import { AuthService } from "@/services/auth.service";

// B20 — returns the real client IP of the current session. The app runs
// behind Vercel's proxy, so the IP must be read from the forwarding
// headers (x-forwarded-for, first entry), never from the socket address.
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ip: getClientIp(req) });
}

async function postSessionHandler(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const authHeader = req.headers.get("authorization");
    const idToken = body.idToken || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined);

    if (!idToken) {
      return NextResponse.json({ error: "Missing token" }, { status: 400 });
    }

    const sessionService = new SessionService();
    const expiresIn = 60 * 60 * 24 * 5 * 1000; // 5 days
    const sessionCookie = await sessionService.createCookie(idToken);

    // Audit sign-ins that create a session here (callback/signup/
    // onboarding). Google/email login audits in AuthService.processLogin
    // (/auth/login). Tenant: token claim first, else the users profile
    // (Google tokens carry no tenantId claim).
    try {
      const decoded: any = await adminAuth.verifyIdToken(idToken);
      let tenantId = decoded.tenantId || decoded.tenant_id;
      if (!tenantId) {
        const profile = await new AuthService().findUserProfile(decoded.uid, decoded.email);
        tenantId = profile?.tenantId || undefined;
      }
      if (tenantId) await new AuditService().log({ action: "auth.sign_in", userId: decoded.uid, tenantId, entityType: "session", metadata: { email: decoded.email || null, ip: getClientIp(req), provider: decoded.firebase?.sign_in_provider || null } });
    } catch { /* audit must never block sign-in */ }
    const response = NextResponse.json({ success: true });

    response.cookies.set("session", sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: expiresIn / 1000,
    });

    return response;
  } catch (err) {
    logger.error("Session Error:", { metadata: { error: err } });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

async function deleteSessionHandler(req: Request) {
  try {
    let token: string | undefined;
    const cookieHeader = req.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader.match(/session=([^;]+)/);
      if (match) token = match[1];
    }
    if (!token) {
      const authHeader = req.headers.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        token = authHeader.split(" ")[1];
      }
    }

    if (token) {
      try {
        let uid: string | undefined;
        try {
          const decoded = await adminAuth.verifySessionCookie(token, false);
          uid = decoded.uid;
        } catch {
          const decoded = await adminAuth.verifyIdToken(token, false);
          uid = decoded.uid;
        }
        if (uid) {
          await adminAuth.revokeRefreshTokens(uid);
        }
      } catch (err: any) {
        logger.warn("DELETE /session token decode warning:", { metadata: { error: err.message } });
      }
    }

    const response = NextResponse.json({ success: true, message: "Logged out successfully" });
    response.cookies.set("session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
    return response;
  } catch (err: any) {
    logger.error("Session DELETE Error:", { metadata: { error: err.message } });
    const response = NextResponse.json({ success: true, message: "Logged out" });
    response.cookies.set("session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
    return response;
  }
}

// T9: session minting is login-equivalent — CSRF origin check, then the
// per-IP auth limit (5/min). Logout gets the origin check only.
export const POST = withOriginCheck(withRateLimit(authRateLimit)(postSessionHandler));
export const DELETE = withOriginCheck(deleteSessionHandler);
