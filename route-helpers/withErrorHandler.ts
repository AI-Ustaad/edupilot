import { NextResponse } from "next/server";
import { logger } from "@/lib/logger/logger";
import { AppError } from "@/errors/AppError";
import { checkOrigin } from "./withOriginCheck";

export function withErrorHandler(handler: Function) {
  return async (req: Request, context: any = {}) => {
    // T9: every mutation wrapped by withErrorHandler gets the CSRF origin
    // check first. Signed webhooks/cron are exempt inside checkOrigin, and
    // GET/HEAD/OPTIONS requests are never checked.
    const rejected = checkOrigin(req);
    if (rejected) return rejected;
    try {
      return await handler(req, context);
    } catch (error: any) {
      const requestId = req.headers.get("x-request-id") || "unknown";
      const tenantId = context?.tenantId || context?.user?.tenantId || "unknown";
      const userId = context?.user?.uid || "unknown";

      logger.error("[API Error]", {
        metadata: {
          requestId,
          tenantId,
          userId,
          error: error.message,
          stack: error.stack,
          path: req.url,
          method: req.method,
        },
      });

      if (error instanceof AppError) {
        const isQuota = error.code === "SUBSCRIPTION_LIMIT" || error.code === "QUOTA_EXCEEDED";
        return NextResponse.json(
          {
            success: false,
            error: isQuota ? "QUOTA_EXCEEDED" : error.code,
            message: error.message,
            data: null,
            errors: error.details || null,
            code: error.code,
            traceId: `trace_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            timestamp: new Date().toISOString(),
          },
          { status: error.statusCode }
        );
      }

      return NextResponse.json(
        {
          success: false,
          message: error.message || "Internal Server Error",
          data: null,
          errors: null,
          traceId: `trace_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
          timestamp: new Date().toISOString(),
        },
        { status: 500 }
      );
    }
  };
}
