// app/api/v1/settings/school-configuration/route.ts
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { hasPermission } from "@/lib/auth/client-rbac";
import { isTenantAdmin } from "@/lib/auth/rbac-guard";
import { configurationService } from "@/services/configuration.service";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";
import { z } from "zod";

const SmartConfigSchema = z.object({
  schoolProfile: z.object({
    name: z.string().min(2, "School name is required"),
    type: z.string(),
    curriculumId: z.string(),
    boardName: z.string().optional(),
    country: z.string().optional(),
    sections: z.array(z.string()).optional(),
  }),
  academicStructure: z.object({
    levels: z.array(z.any()),
    grades: z.array(z.any()),
    allSubjects: z.array(z.any()),
    requiredLabs: z.array(z.any()).optional(),
    requiredTeachers: z.record(z.any()).optional(),
    departments: z.array(z.any()).optional(),
  })
});

// Item D (Phase B, 11 Dec 2026): GET is the app-bootstrap read —
// ConfigurationProvider fetches it for EVERY signed-in role and
// RuntimeProvider replaces the whole protected shell with "System
// Initialization Failed" when it errors. Gating it on settings.view
// (held only by admin spellings) therefore blocked parents, teachers
// and students from the entire app, including /parent/dashboard.
// Precedent: GET /api/v1/academic-year/current is auth+tenant only for
// the same reason. The tenant always comes from the session user
// (withTenant), never from the request, so a caller can only ever read
// their own tenant's configuration. Callers WITH settings.view still
// receive the full configuration + history; every other known role
// receives only the bootstrap subset the runtime shell legitimately
// needs (school identity + academic structure names), with no history,
// metadata, or staffing/lab requirements. Unknown roles stay denied.
const BOOTSTRAP_CONFIG_FIELDS = [
  "tenantId",
  "status",
  "state",
  "stateLabel",
  "schoolName",
  "schoolType",
  "boardName",
  "country",
  "levels",
  "classes",
  "classCount",
  "classSummary",
  "subjects",
  "subjectCount",
  "sectionCount",
  "sectionNames",
  "enabledFeatures",
] as const;

function toBootstrapConfiguration(configuration: any): Record<string, any> {
  const bootstrap: Record<string, any> = {};
  for (const field of BOOTSTRAP_CONFIG_FIELDS) {
    if (configuration?.[field] !== undefined) {
      bootstrap[field] = configuration[field];
    }
  }
  return bootstrap;
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(async (_req: Request, context: TenantContext) => {
      const { tenantId, user } = context;

      const role = (user as any)?.role as string | undefined;
      if (!role) {
        return createErrorResponse(401, "Unauthorized");
      }
      const KNOWN_ROLES = new Set([
        "admin",
        "schoolAdmin",
        "superAdmin",
        "super_admin",
        "super-admin",
        "principal",
        "teacher",
        "accountant",
        "parent",
        "student",
      ]);
      if (!KNOWN_ROLES.has(role)) {
        return createErrorResponse(403, "Forbidden");
      }
      const canViewFullConfiguration =
        isTenantAdmin(role) || hasPermission(role, PERMISSIONS.settings.view);

      const loadResult = await configurationService.loadConfiguration(tenantId);

      if (loadResult.status === "NOT_CONFIGURED") {
        return NextResponse.json({
          success: true,
          data: {
            configuration: null,
            history: [],
            status: loadResult.status,
            nextAction: loadResult.nextAction,
          },
        });
      }

      const configuration = (loadResult as any).configuration || await configurationService.getConfigurationViewModel(tenantId);

      if (!canViewFullConfiguration) {
        return createSuccessResponse({
          configuration: toBootstrapConfiguration(configuration),
          history: [],
          status: loadResult.status,
        });
      }

      const history = await configurationService.getConfigurationHistoryViewModel(tenantId);

      return createSuccessResponse({ configuration, history, status: loadResult.status });
    })
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.update)(async (req: Request, context: TenantContext) => {
        const { tenantId, user } = context;

        if (!user) {
          return createErrorResponse(401, "Unauthorized");
        }

        const body = await req.json();

        const parsed = SmartConfigSchema.safeParse(body);
        if (!parsed.success) {
          return createErrorResponse(400, "Invalid configuration payload", parsed.error.errors);
        }

        try {
          const result = await configurationService.saveAndPublishConfiguration(parsed.data, tenantId, user.uid, user.role);

          return createSuccessResponse({
            success: true,
            configuration: result,
            status: "CONFIGURED",
          }, { message: "Configuration Published Successfully" });
        } catch (error) {
          return NextResponse.json({
            success: false,
            error: error instanceof Error ? error.message : "Failed to save configuration",
          }, { status: 400 });
        }
      })
    )
  )
);
