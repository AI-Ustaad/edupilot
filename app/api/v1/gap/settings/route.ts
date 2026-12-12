export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { getGapSettings, saveGapSettings } from "@/lib/gap/service";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.settings.view)(async (_req: Request, { tenantId }: TenantContext) =>
    createSuccessResponse(await getGapSettings(tenantId)))
)));
export const PUT = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.settings.manage)(async (req: Request, { tenantId }: TenantContext) => {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return createErrorResponse(400, "Invalid body");
    try { return createSuccessResponse(await saveGapSettings(tenantId, body)); }
    catch (e: any) { return createErrorResponse(400, e?.message || "Save failed"); }
  })
)));
