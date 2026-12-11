export const dynamic = 'force-dynamic';
import { z } from "zod";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";
import { ParentAlertService } from "@/services/parent-alert.service";
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/alerts — delivery log for parent email alerts
// (feature #2) plus the tenant's per-type email toggles. Admin-only:
// every alert attempt (sent / failed / no-email / disabled) with provider
// message id or error, newest first. Read-only: defaults are computed in
// memory, never written back.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.alerts.view)(async (req: Request, { tenantId }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const limit = Math.min(Math.max(Number(searchParams.get("limit") || 100) || 100, 1), 200);
        const repo = new AlertDeliveryRepository();
        const [deliveries, emailAlertToggles] = await Promise.all([
          repo.listByTenant(tenantId, limit),
          new ParentAlertService().getEmailAlertToggles(tenantId),
        ]);
        return createSuccessResponse({ deliveries, emailAlertToggles });
      })
    )
  )
);

// Only the alert types the codebase already defines are toggleable; the
// admin test alert is deliberately not one of them. Unknown keys are
// rejected rather than silently stored.
const UpdateTogglesSchema = z.object({
  toggles: z
    .object({
      absence: z.boolean().optional(),
      "fee-due": z.boolean().optional(),
      results: z.boolean().optional(),
      "payment-receipt": z.boolean().optional(),
    })
    .strict()
    .refine((t) => Object.keys(t).length > 0, { message: "At least one toggle is required" }),
});

// PUT /api/v1/admin/alerts — update per-type email toggles (feature #2).
// Persists to tenant settings (settings/general.emailAlertToggles) and is
// honored by ParentAlertService.sendAlert: a disabled type sends no email
// and is logged as `disabled`, never `sent`. WhatsApp/SMS stay deferred.
export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.alerts.manage)(async (req: Request, { tenantId }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const parsed = UpdateTogglesSchema.safeParse(body);
        if (!parsed.success) {
          return createErrorResponse(400, "Validation failed", parsed.error.errors);
        }
        const emailAlertToggles = await new ParentAlertService().updateEmailAlertToggles(
          tenantId,
          parsed.data.toggles
        );
        return createSuccessResponse(
          { emailAlertToggles },
          { message: "Email alert settings updated" }
        );
      })
    )
  )
);
