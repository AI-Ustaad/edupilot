export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { DepartmentRepository } from "@/repositories/department.repository";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(withAuth(withTenant(async (_req: Request, { tenantId }: TenantContext) => {
  const departments = await new DepartmentRepository().getAll(tenantId);
  return createSuccessResponse({ departments });
})));

export const POST = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.staff.manage)(async (req: Request, { tenantId, user }: any) => {
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || "").trim();
    if (!name) return createErrorResponse(400, "Department name is required");
    const repo = new DepartmentRepository();
    const result = await repo.createAbsentByName(tenantId, name, {
      code: String(body.code || name.slice(0, 4).toUpperCase()),
      description: body.description ? String(body.description) : undefined,
      deleted: false,
      createdBy: user?.uid,
    });
    return createSuccessResponse(result, { message: result.created ? "Department created" : "Department already exists" });
  })
)));
