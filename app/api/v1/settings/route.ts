// app/api/v1/settings/route.ts
export const dynamic = 'force-dynamic';
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { configurationService } from "@/services/configuration.service"; // 🚀 FIX: configurationService
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import type { TenantContext } from "@/types/api";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.view)(async (_req: Request, { tenantId }: TenantContext) => {
        const config = await configurationService.getConfigurationViewModel(tenantId);
        
        if (!config) {
          return createSuccessResponse({ schoolName: "", schoolType: "Private", affiliation: "", classes: [], subjects: [] });
        }

        return createSuccessResponse({
          schoolName: config.schoolName,
          schoolType: config.schoolType,
          affiliation: config.boardName,
          levelsOffered: config.levels,
          classes: config.classes || [],
          subjects: config.subjects || [],
          // T8: the view model already falls back to the neutral default
          // ["A"] (see mapAcademic) when the tenant has no section data.
          sectionNames: config.sectionNames || ["A"],
        });
      })
    )
  )
);

export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const current = await configurationService.getConfigurationViewModel(tenantId);
        const repo = new ConfigurationRepository();
        const existingConfig = await repo.getConfiguration(tenantId);

        // Audit 27 Dec 2026: the Curriculum Settings page PUTs
        // { subjects: [...] } / { classes: [...] }, but this handler
        // ignored the body and re-saved the existing config — the UI
        // toasted "Settings updated!" while nothing persisted. Honour
        // body subjects/classes when present, preserving each existing
        // class's scheme of study by name.
        const existingGrades = existingConfig?.academic?.classes?.length
          ? existingConfig.academic.classes.map((c) => ({
              id: c.id,
              name: c.name,
              level: c.level,
              schemeOfStudy: {
                subjects: (c.subjects || []).map((s) => ({ name: s })),
              },
            }))
          : [
              {
                id: "grade_1",
                name: "Class 1",
                level: "Primary",
                schemeOfStudy: { subjects: [{ name: "English" }, { name: "Mathematics" }] },
              },
            ];

        const currentGrades = Array.isArray(body.classes) && body.classes.length > 0
          ? body.classes
              .map((c: any) => {
                const name = String(c?.name || c?.classGrade || "").trim();
                if (!name) return null;
                const existing = existingGrades.find(
                  (g) => g.name.toLowerCase() === name.toLowerCase()
                );
                return existing
                  ? { ...existing, name }
                  : {
                      id: `grade_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
                      name,
                      level: c?.level || "Primary",
                      schemeOfStudy: { subjects: [] as { name: string }[] },
                    };
              })
              .filter(Boolean)
          : existingGrades;

        const existingSubjects = existingConfig?.academic?.subjects?.length
          ? existingConfig.academic.subjects.map((s) =>
              typeof s === "string" ? { id: s, name: s } : s
            )
          : [{ id: "sub_eng", name: "English" }, { id: "sub_math", name: "Mathematics" }];

        // Audit 29 Dec 2026: subject delete. An explicit subjects array
        // (even empty) is honoured; removing a subject still assigned in
        // a class scheme of study is refused with a clear error.
        if (Array.isArray(body.subjects)) {
          const kept = new Set(body.subjects.map((s: any) => String(typeof s === "string" ? s : s?.name || "").trim().toLowerCase()));
          const inUse = new Set<string>();
          for (const g of existingGrades) {
            for (const s of g.schemeOfStudy?.subjects || []) inUse.add(String(s.name).toLowerCase());
          }
          const removedInUse = (existingConfig?.academic?.subjects || [])
            .map((s: any) => String(typeof s === "string" ? s : s?.name || ""))
            .filter((name: string) => name && !kept.has(name.toLowerCase()) && inUse.has(name.toLowerCase()));
          if (removedInUse.length > 0) {
            return createErrorResponse(400, `Cannot delete subject "${removedInUse[0]}" — it is assigned to a class. Remove it from the class scheme of study first.`);
          }
        }
        const currentSubjects = Array.isArray(body.subjects)
          ? Array.from(
              new Map(
                body.subjects
                  .map((s: any) => String(typeof s === "string" ? s : s?.name || "").trim())
                  .filter(Boolean)
                  .map((name: string) => [name.toLowerCase(), { id: name, name }])
              ).values()
            )
          : existingSubjects;

        const currentLevels = existingConfig?.academic?.levels?.length
          ? existingConfig.academic.levels
          : ["Primary"];

        await configurationService.saveAndPublishConfiguration(
          {
            schoolProfile: {
              name: body.schoolName || existingConfig?.school?.name || current?.schoolName || "",
              type: body.schoolType || existingConfig?.school?.type || current?.schoolType || "Private",
              curriculumId: body.curriculumId || existingConfig?.school?.curriculumId || "custom",
              boardName: body.affiliation || existingConfig?.school?.boardName || current?.boardName || "Custom Board",
              sections: body.sectionNames || existingConfig?.academic?.sectionNames || current?.sectionNames || ["A"],
            },
            academicStructure: {
              levels: currentLevels,
              grades: currentGrades,
              allSubjects: currentSubjects,
              requiredLabs: existingConfig?.academic?.requiredLabs || [],
              requiredTeachers: existingConfig?.academic?.requiredTeachers || {},
            },
          },
          tenantId,
          user.uid,
          user.role
        );

        return createSuccessResponse({ success: true }, { message: "School configuration updated" });
      })
    )
  )
);
