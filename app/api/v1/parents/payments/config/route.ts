export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { PaymentConfigRepository } from "@/repositories/payment-config.repository";
import { getGatewayAvailability } from "@/lib/payments/gateway-config";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import type { TenantContext } from "@/types/api";

// GET /api/v1/parents/payments/config — which gateways the parent can
// actually pay with right now. Booleans only: no secret, no env value,
// no checkout URL is ever exposed here.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (_req: Request, { tenantId }: TenantContext) => {
        const config = await new PaymentConfigRepository().get(tenantId);
        const availability = getGatewayAvailability({
          jazzcashEnabled: config.jazzcashEnabled,
          easypaisaEnabled: config.easypaisaEnabled,
        });
        return createSuccessResponse({
          jazzcash: {
            enabled: availability.jazzcash.enabled,
            configured: availability.jazzcash.configured,
            env: availability.jazzcash.env,
            available: availability.jazzcash.enabled && availability.jazzcash.configured,
          },
          easypaisa: {
            enabled: availability.easypaisa.enabled,
            configured: availability.easypaisa.configured,
            env: availability.easypaisa.env,
            available: availability.easypaisa.enabled && availability.easypaisa.configured,
          },
          anyAvailable: availability.anyAvailable,
        });
      })
    )
  )
);
