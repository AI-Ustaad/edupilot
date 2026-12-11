// app/api/v1/parents/child/[id]/route.ts
// Batch 3 item 4 — GET one linked child's profile for
// /parent/child/[id] (the dashboard child card previously led
// nowhere).
//
// Authorization: same stack as the other parent APIs
// (withAuth → withTenant → parents.view) PLUS an explicit parent-role
// check (admins also hold parents.view). Ownership is enforced in
// ParentsService.getOwnChild via the parent document's studentIds
// (incl. the legacy userId fallback): another family's child, another
// tenant's student, or a missing/deleted record all answer the same
// 404, so existence never leaks. The health summary is read only
// AFTER that ownership check passes — HealthService.getHealth is the
// unscoped read, so it must never be called before getOwnChild
// succeeds (getHealthForParent would re-check ownership, but its
// parent lookup has no legacy userId fallback and would 403 legacy
// parents whose child this legitimately is). Read-only.
export const dynamic = "force-dynamic";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { HealthService } from "@/services/health.service";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { logger } from "@/lib/logger/logger";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(
        async (req: Request, { tenantId, user }: TenantContext) => {
          if (user.role !== "parent") {
            return createErrorResponse(403, "Access denied");
          }

          const url = new URL(req.url);
          const segments = url.pathname.split("/").filter(Boolean);
          // .../parents/child/[id]
          const studentId = segments[segments.length - 1];
          if (!studentId || studentId === "child") {
            return createErrorResponse(404, "Child not found");
          }

          const service = new ParentsService();
          const child = await service.getOwnChild(user.uid, studentId, tenantId);
          if (!child) {
            return createErrorResponse(404, "Child not found");
          }

          // Ownership proven above; attach a health SUMMARY only (the
          // full record lives on /parent/health). A health read failure
          // must not take the whole child page down.
          let healthSummary: {
            bloodGroup: string | null;
            allergies: string[];
            chronicConditions: string[];
            emergencyContacts: { name: string; relation?: string; phone: string }[];
          } | null = null;
          try {
            const record = await new HealthService().getHealth(child.id, tenantId);
            if (record) {
              healthSummary = {
                bloodGroup: record.bloodGroup || null,
                allergies: record.allergies || [],
                chronicConditions: record.chronicConditions || [],
                emergencyContacts: record.emergencyContacts || [],
              };
            }
          } catch (err) {
            logger.error(
              `[parents/child] health summary read failed for student ${child.id}`,
              { metadata: { error: err } }
            );
          }

          return createSuccessResponse({ ...child, healthSummary });
        }
      )
    )
  )
);
