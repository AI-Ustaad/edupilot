export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';
import { HealthService } from "@/services/health.service";
import type { TenantContext } from "@/types/api";

// GET /api/v1/admin/health — health directory (admin only): every student
// with their blood group, allergies, chronic conditions and emergency
// contacts, plus whether a full health record has been saved yet.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.view)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new HealthService();
        const directory = await service.listDirectory(tenantId);
        return createSuccessResponse({ students: directory });
      })
    )
  )
);

// POST /api/v1/admin/health — create/update a student's health record
// (admin only). Body: { studentId, bloodGroup, allergies,
// chronicConditions, vaccinations, emergencyContacts, medicalNotes, doctor }.
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.health.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => null);
        const studentId = body?.studentId;
        if (!studentId || typeof studentId !== "string") {
          return createErrorResponse(400, "studentId is required");
        }
        const service = new HealthService();
        try {
          const record = await service.upsertHealth(studentId, body ?? {}, tenantId, user.uid);
          return createSuccessResponse(record);
        } catch (err: any) {
          if (String(err?.message || "").includes("not found")) {
            return createErrorResponse(404, err.message);
          }
          throw err;
        }
      })
    )
  )
);
