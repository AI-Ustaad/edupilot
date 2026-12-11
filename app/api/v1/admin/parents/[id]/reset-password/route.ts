// app/api/v1/admin/parents/[id]/reset-password/route.ts
// Item 9 — POST: an admin sets a new password for an existing parent
// portal account in their own tenant. The Parents Directory previously
// offered only create/delete for portal accounts, so a parent who lost
// their password could not be let back in (delete + recreate collides
// with the surviving Auth login). Chosen UX: the admin ENTERS the new
// password in the confirmation dialog — no generated temporary password
// is returned, so no secret ever travels back in a response or log.
// Gated on parents.update (admin-only, same level as parents.create /
// parents.delete); tenant isolation and the audit entry live in
// ParentsService.resetParentPassword.
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ParentsService } from "@/services/parents.service";
import { ResetParentPasswordSchema } from "@/validators/parent";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const segments = url.pathname.split("/").filter(Boolean);
        // .../admin/parents/[id]/reset-password
        const parentId = segments[segments.length - 2];

        if (!parentId || parentId === "parents") {
          return createErrorResponse(400, "Parent ID is required");
        }

        let body: unknown;
        try {
          body = await req.json();
        } catch {
          return createErrorResponse(400, "Validation failed");
        }

        const parsed = ResetParentPasswordSchema.safeParse(body);
        if (!parsed.success) {
          return createErrorResponse(400, "Validation failed", parsed.error.errors);
        }

        const service = new ParentsService();
        await service.resetParentPassword(parentId, parsed.data.password, tenantId, user.uid);

        // Never echo the password back.
        return createSuccessResponse(null, { message: "Parent password reset successfully" });
      })
    )
  )
);
