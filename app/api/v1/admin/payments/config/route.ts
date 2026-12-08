export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { PaymentConfigRepository } from "@/repositories/payment-config.repository";
import { getGatewayAvailability } from "@/lib/payments/gateway-config";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/payments/config — admin toggles + gateway env status.
// The response shows each gateway as configured/missing by NAME only —
// secret values are never read out of env and never returned.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.payments.view)(async (_req: Request, { tenantId }: TenantContext) => {
        const repo = new PaymentConfigRepository();
        const config = await repo.get(tenantId);
        const availability = getGatewayAvailability({
          jazzcashEnabled: config.jazzcashEnabled,
          easypaisaEnabled: config.easypaisaEnabled,
        });
        return createSuccessResponse({
          config: {
            jazzcashEnabled: config.jazzcashEnabled,
            easypaisaEnabled: config.easypaisaEnabled,
            remindersEnabled: config.remindersEnabled,
          },
          gateways: {
            jazzcash: {
              enabled: availability.jazzcash.enabled,
              configured: availability.jazzcash.configured,
              env: availability.jazzcash.env,
              missingEnvVars: availability.jazzcash.missingEnvVars,
            },
            easypaisa: {
              enabled: availability.easypaisa.enabled,
              configured: availability.easypaisa.configured,
              env: availability.easypaisa.env,
              missingEnvVars: availability.easypaisa.missingEnvVars,
            },
          },
          // Reminder channels: email is live (#2); SMS/WhatsApp are stubs.
          channels: {
            email: { status: "live" },
            sms: { status: "not-connected" },
            whatsapp: { status: "not-connected" },
          },
        });
      })
    )
  )
);

// PUT /api/v1/admin/payments/config — flip the admin toggles only.
// Credentials are env vars in Vercel; they can never be set from here.
export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.payments.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const patch: Record<string, boolean> = {};
        for (const key of ["jazzcashEnabled", "easypaisaEnabled", "remindersEnabled"] as const) {
          if (typeof body?.[key] === "boolean") patch[key] = body[key];
        }
        if (Object.keys(patch).length === 0) {
          return createErrorResponse(400, "No valid toggles provided");
        }
        const repo = new PaymentConfigRepository();
        const saved = await repo.save(tenantId, patch, user.uid);
        return createSuccessResponse({
          jazzcashEnabled: saved.jazzcashEnabled,
          easypaisaEnabled: saved.easypaisaEnabled,
          remindersEnabled: saved.remindersEnabled,
        });
      })
    )
  )
);
