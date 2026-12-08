export const dynamic = 'force-dynamic';
import { z } from "zod";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ParentAlertService } from "@/services/parent-alert.service";
import type { TenantContext } from "@/types/api";

const TestAlertSchema = z.object({
  to: z.string().email("A valid email address is required"),
});

// POST /api/v1/admin/alerts/test — admin-only test alert (feature #2).
// Sends a test email ONLY to the typed address, never to real parents,
// so live verification can confirm delivery to a real inbox.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.alerts.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const parsed = TestAlertSchema.safeParse(body);
        if (!parsed.success) {
          return createErrorResponse(400, "Validation failed", parsed.error.errors);
        }

        const service = new ParentAlertService();
        const outcome = await service.sendTestAlert(tenantId, parsed.data.to, user.uid);

        if (outcome.status === "failed") {
          return createErrorResponse(502, outcome.error || "Test email failed to send", [
            { status: outcome.status, email: outcome.email },
          ]);
        }

        return createSuccessResponse(
          { status: outcome.status, email: outcome.email, providerMessageId: outcome.providerMessageId },
          { message: "Test alert sent" }
        );
      })
    )
  )
);
