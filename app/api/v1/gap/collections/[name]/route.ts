export const dynamic = "force-dynamic";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { GAP_COLLECTIONS } from "@/lib/gap/service";
import { BaseRepository } from "@/repositories/base.repository";
import type { TenantContext } from "@/types/api";

// Generic tenant-scoped CRUD for gap collections (promise-to-pay,
// compliance, academy batches/tests/lectures). Whitelist only.
function repoFor(name: string) {
  const def = GAP_COLLECTIONS[name];
  return def ? new BaseRepository<any>(def.collection) : null;
}
const guard = (handler: any) => withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.settings.view)(handler)
)));
const guardWrite = (handler: any) => withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.settings.manage)(handler)
)));

export const GET = guard(async (_req: Request, ctx: TenantContext & { params: { name: string } }) => {
  const repo = repoFor(ctx.params.name);
  if (!repo) return createErrorResponse(404, "Unknown collection");
  return createSuccessResponse(await repo.findAll(ctx.tenantId));
});
export const POST = guardWrite(async (req: Request, ctx: TenantContext & { params: { name: string } }) => {
  const repo = repoFor(ctx.params.name);
  if (!repo) return createErrorResponse(404, "Unknown collection");
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return createErrorResponse(400, "Invalid body");
  const { id, tenantId, schoolId, ...clean } = body;
  if (ctx.params.name === "reconcile") return createErrorResponse(404, "Unknown collection");
  const newId = await repo.create(clean, ctx.tenantId);
  return createSuccessResponse({ id: newId, ...clean });
});
export const PUT = guardWrite(async (req: Request, ctx: TenantContext & { params: { name: string } }) => {
  const repo = repoFor(ctx.params.name);
  if (!repo) return createErrorResponse(404, "Unknown collection");
  const body = await req.json().catch(() => null);
  if (!body?.id) return createErrorResponse(400, "id required");
  const { id, tenantId, schoolId, ...clean } = body;
  await repo.update(id, clean, ctx.tenantId);
  return createSuccessResponse({ id, ...clean });
});
export const DELETE = guardWrite(async (req: Request, ctx: TenantContext & { params: { name: string } }) => {
  const repo = repoFor(ctx.params.name);
  if (!repo) return createErrorResponse(404, "Unknown collection");
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return createErrorResponse(400, "id required");
  await repo.delete(id, ctx.tenantId);
  return createSuccessResponse({ deleted: id });
});
