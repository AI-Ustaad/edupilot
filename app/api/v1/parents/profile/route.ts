// app/api/v1/parents/profile/route.ts
// Batch 3 item 3 — GET the signed-in parent's OWN profile (account
// fields + linked children) for /parent/profile. There was no parent
// profile/settings surface before this.
//
// Authorization: same stack as the other parent APIs
// (withAuth → withTenant → parents.view), PLUS an explicit parent-role
// check — admins also hold parents.view, and this endpoint must only
// ever serve a parent their own record. Identity and tenant come from
// the session only; no id parameter is accepted, so another parent's
// or another tenant's data cannot be requested. Read-only: GET never
// writes business data.
export const dynamic = "force-dynamic";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(
        async (req: Request, { tenantId, user }: TenantContext) => {
          if (user.role !== "parent") {
            return createErrorResponse(403, "Access denied");
          }
          const service = new ParentsService();
          const profile = await service.getOwnProfile(user.uid, tenantId);
          if (!profile) {
            return createErrorResponse(404, "Parent profile not found");
          }
          return createSuccessResponse(profile);
        }
      )
    )
  )
);
