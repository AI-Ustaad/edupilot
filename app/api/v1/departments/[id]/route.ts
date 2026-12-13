export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { DepartmentRepository } from "@/repositories/department.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import type { TenantContext } from "@/types/api";

// DELETE /api/v1/departments/[id] — remove an EMPTY department only.
// A department with staff assigned is refused with the count, so staff
// records never point at a deleted department. Soft delete (deleted:true)
// matches DepartmentRepository.getAll's filter.
export const DELETE = withErrorHandler(withAuth(withTenant(
  withPermission(PERMISSIONS.staff.manage)(async (req: Request, { tenantId }: TenantContext) => {
    const id = decodeURIComponent(new URL(req.url).pathname.split("/").pop() || "");
    if (!id) return createErrorResponse(400, "Department ID is required");
    const repo = new DepartmentRepository();
    const departments = await repo.getAll(tenantId);
    const dept = departments.find((d) => d.id === id);
    if (!dept) return createErrorResponse(404, "Department not found");
    const staff = await new StaffRepository().findAll(tenantId);
    const assigned = (staff as any[]).filter(
      (m) => !m?.deleted && m?.status !== "archived" &&
        String(m?.department || "").trim().toLowerCase() === String(dept.name || "").trim().toLowerCase()
    );
    if (assigned.length > 0) {
      return createErrorResponse(400, `Cannot delete "${dept.name}": ${assigned.length} staff member${assigned.length === 1 ? " is" : "s are"} assigned to it. Reassign them first.`);
    }
    await repo.update(id, { deleted: true } as any, tenantId);
    return createSuccessResponse(null, { message: "Department deleted" });
  })
)));
