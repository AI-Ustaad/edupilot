import { logger } from "@/lib/logger/logger";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { ConfigurationCacheService } from "@/services/configuration-cache.service";
import { ConfigurationHealthService } from "@/services/configuration-health.service";
import { TenantService } from "@/services/tenant.service";
import type { ITenantService } from "@/interfaces/ITenantService";
import { versionEngine, type UpgradeCheckResult } from "@/education/engines/version.engine";
import { mapConfigurationToViewModel, mapHistory } from "@/lib/mappers";
import { ConfigurationInvalidError, ConfigurationValidationError, ConfigurationNotFoundError } from "@/lib/errors/configuration.errors";
import type { MasterSchoolConfiguration } from "@/types/configuration";
import type { SchoolConfigurationViewModel, ConfigurationHistoryViewModel } from "@/types/viewmodels";
import type { ConfigurationLoadResult, ConfigurationStatus, ConfigurationHealthResult } from "@/types/configuration/status";
import type { IConfigurationService } from "@/interfaces/IConfigurationService";
import type { WizardInput } from "@/types/configuration/wizard";
import { createVersion, buildDefaultConfiguration } from "@/types/configuration/wizard";
import { nowISO } from "@/lib/date";
import { isSuperAdmin } from "@/lib/auth/rbac-guard";
import { configurationProvisioningService } from "@/services/configuration-provisioning.service";
import type { IConfigurationProvisioningService } from "@/interfaces/IConfigurationProvisioningService";
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";
import { SectionRepository } from "@/repositories/section.repository";
import type { Section } from "@/repositories/section.repository";
import { TenantRepository } from "@/repositories/tenant.repository";
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";
import { ExamTermRepository } from "@/repositories/exam-term.repository";

/**
 * T11: cross-module repositories ConfigurationService reaches through
 * instead of adminDb. All optional with real defaults, so existing
 * callers (and tests that construct with fewer args) are unaffected.
 */
export interface ConfigurationCrossModuleDeps {
  tenants: Pick<TenantRepository, "findById" | "updateProfile">;
  sections: Pick<SectionRepository, "listRawByTenant" | "reconcileSectionMatrix">;
  feeStructures: Pick<FeeStructureRepository, "ensureFeeHead">;
  examTerms: Pick<ExamTermRepository, "ensureExamTerm">;
}

/** Narrow structural types for legacy / untyped shapes (T12: replaces explicit-any casts). */
interface LegacyTenantProfile {
  name?: string;
  schoolName?: string;
  type?: string;
  boardName?: string;
  country?: string;
  academicYearId?: string;
  academicYear?: string;
  curriculumId?: string;
}
/** A stored configuration may still carry the old flat profile fields. */
type LegacyFlatConfiguration = MasterSchoolConfiguration & {
  schoolName?: string;
  schoolType?: "Private" | "Government" | "Madrissa";
  boardName?: string;
  country?: string;
};
/** Wizard input may carry optional fee/exam extras not in WizardInput. */
type WizardInputExtras = WizardInput & {
  currency?: string;
  feeCategories?: Array<string | { name?: string }>;
  examTerms?: Array<string | { name?: string }>;
};
/** A stored section row may still carry legacy `name` / `section` fields. */
type LegacySectionRow = Section & { id: string; name?: string; section?: string };

export class ConfigurationService implements IConfigurationService {
  private readonly crossModule: ConfigurationCrossModuleDeps;

  constructor(
    private readonly repo = new ConfigurationRepository(),
    private readonly cache = new ConfigurationCacheService(),
    private readonly healthService = new ConfigurationHealthService(),
    private readonly provisioningService: IConfigurationProvisioningService = configurationProvisioningService,
    private readonly tenantService: ITenantService = new TenantService(),
    crossModule?: Partial<ConfigurationCrossModuleDeps>
  ) {
    this.crossModule = {
      tenants: crossModule?.tenants ?? new TenantRepository(),
      sections: crossModule?.sections ?? new SectionRepository(),
      feeStructures: crossModule?.feeStructures ?? new FeeStructureRepository(),
      examTerms: crossModule?.examTerms ?? new ExamTermRepository(),
    };
  }

  async getConfigurationViewModel(tenantId: string): Promise<SchoolConfigurationViewModel | null> {
    const cached = await this.cache.getConfiguration(tenantId);
    let config = cached;
    if (!config) {
      config = await this.repo.getConfiguration(tenantId);
      if (config) {
        await this.cache.setConfiguration(tenantId, config);
        logger.info("CONFIGURATION_LOADED", { tenantId });
      }
    }

    // T11: tenant profile comes from TenantRepository, never adminDb.
    let tenantData: LegacyTenantProfile | null = null;
    try {
      const tenant = await this.crossModule.tenants.findById(tenantId, tenantId);
      if (tenant) tenantData = tenant as unknown as LegacyTenantProfile;
    } catch {
      // non-fatal
    }

    if (!config) {
      // Batch 4 item 2: no stored configuration exists, so the state
      // is honestly Draft/not-configured. The old default asserted
      // "Published" + isConfigured with invented configured/published
      // timestamps. Structure is still returned so the app shell and
      // setup wizard can render.
      config = {
        id: `config_${tenantId}`,
        tenantId,
        state: "Draft",
        metadata: {
          tenantId,
          schemaVersion: 2,
          configurationVersion: 1,
          environment: "production",
          region: "default",
          timezone: "UTC",
          academicYearId: tenantData?.academicYearId || tenantData?.academicYear || "ay-2026",
          currentSnapshotId: null,
          isConfigured: false,
          configuredAt: undefined,
          configuredBy: undefined,
          publishedAt: undefined,
          lastModified: new Date().toISOString(),
        },
        version: {
          id: "v_0",
          number: 0,
          createdBy: "",
          createdAt: "",
          publishedBy: undefined,
          publishedAt: undefined,
          reason: "",
          checksum: "",
        },
        school: {
          // T6: identity comes from the tenant doc only. No tenantId
          // string-match may pick a school name/type/board/curriculum,
          // and the fallback is neutral — never a real school's name.
          name: tenantData?.name || tenantData?.schoolName || "Your School",
          type: tenantData?.type || "Private",
          curriculumId: tenantData?.curriculumId || "federal",
          boardName: tenantData?.boardName || "Private School (SNC Based)",
          country: tenantData?.country || "PK",
        },
        academic: {
          levels: ["Primary", "Middle", "Secondary"],
          classes: [],
          // T8: no stored section data — the neutral default only. Never
          // invent ["A","B","C"] for a tenant that has not configured sections.
          sectionNames: ["A"],
          subjects: [],
          requiredLabs: [],
          requiredTeachers: {},
        },
        features: {} as MasterSchoolConfiguration["features"],
      };
    }

    if (config) {
      // Fallback school profile fields
      if (!config.school) config.school = {} as MasterSchoolConfiguration["school"];
      const legacyConfig = config as LegacyFlatConfiguration;
      const existingName = config.school.name || legacyConfig.schoolName;
      if (existingName && existingName !== "Unknown School" && existingName !== "N/A") {
        config.school.name = existingName;
      } else if (tenantData?.name || tenantData?.schoolName) {
        config.school.name = tenantData.name || tenantData.schoolName;
      } else {
        config.school.name = "Your School";
      }

      if (!config.school.type || config.school.type === "N/A") {
        config.school.type = legacyConfig.schoolType || tenantData?.type || "Private";
      }
      if (!config.school.boardName || config.school.boardName === "N/A") {
        config.school.boardName = legacyConfig.boardName || tenantData?.boardName || "Private School (SNC Based)";
      }
      if (!config.school.country || config.school.country === "N/A") {
        config.school.country = legacyConfig.country || tenantData?.country || "PK";
      }

      if (!config.academic) config.academic = {} as MasterSchoolConfiguration["academic"];

      // Reconcile with sections from database (or SectionRepository in production)
      try {
        const sections = await this.crossModule.sections.listRawByTenant(tenantId);
        if (sections.length > 0) {
          const uniqueClasses = new Map<string, any>();
          const uniqueSecs = new Set<string>();

          sections.filter((d: any) => !d.deleted).forEach((d: any) => {
            const rawGrade = d.classGrade || d.name;
            const normGrade = formatClassLabel(rawGrade);
            const secLetter = normalizeSectionName(d.sectionName || d.section);

            if (normGrade && !uniqueClasses.has(normGrade)) {
              const numMatch = normGrade.match(/\d+/);
              const num = numMatch ? parseInt(numMatch[0], 10) : 1;
              const level = num <= 5 ? "Primary" : (num <= 8 ? "Middle" : "Secondary");
              uniqueClasses.set(normGrade, {
                id: d.id || `cls_${num}`,
                name: normGrade,
                level: d.level || level,
              });
            }
            if (secLetter) {
              uniqueSecs.add(secLetter);
            }
          });

          if (uniqueClasses.size > 0) {
            config.academic.classes = Array.from(uniqueClasses.values()).sort((a, b) => {
              const numA = parseInt(a.name.replace(/\D/g, ""), 10) || 0;
              const numB = parseInt(b.name.replace(/\D/g, ""), 10) || 0;
              return numA - numB;
            });
          }
          if (uniqueSecs.size > 0) {
            config.academic.sectionNames = Array.from(uniqueSecs).sort();
          }
        }
      } catch {
        // non-fatal
      }

      // If classes are still empty, reconcile with canonical SectionRepository
      if (!config.academic.classes || config.academic.classes.length === 0) {
        try {
          const canonicalSections = await this.crossModule.sections.reconcileSectionMatrix(tenantId);
          if (canonicalSections && canonicalSections.length > 0) {
            const uniqueClasses = new Map<string, { id: string; name: string; level: string }>();
            const uniqueSecs = new Set<string>();

            for (const sec of canonicalSections) {
              const rawGrade = sec.classGrade || (sec as LegacySectionRow).name;
              const normGrade = formatClassLabel(rawGrade);
              const secLetter = normalizeSectionName(sec.sectionName || (sec as LegacySectionRow).section);
              
              if (normGrade && !uniqueClasses.has(normGrade)) {
                const numMatch = normGrade.match(/\d+/);
                const num = numMatch ? parseInt(numMatch[0], 10) : 1;
                const level = num <= 5 ? "Primary" : (num <= 8 ? "Middle" : "Secondary");
                uniqueClasses.set(normGrade, {
                  id: `cls_${num}`,
                  name: normGrade,
                  level,
                });
              }
              if (secLetter) {
                uniqueSecs.add(secLetter);
              }
            }

            if (uniqueClasses.size >= 10) {
              config.academic.classes = Array.from(uniqueClasses.values()).sort((a, b) => {
                const numA = parseInt(a.name.replace(/\D/g, ""), 10) || 0;
                const numB = parseInt(b.name.replace(/\D/g, ""), 10) || 0;
                return numA - numB;
              });
            }
            // T8: any real sections win, however many the tenant has —
            // a 2-section tenant (e.g. ["Blue","Red"]) must not be
            // overwritten with an invented ["A","B","C"].
            if (uniqueSecs.size > 0) {
              config.academic.sectionNames = Array.from(uniqueSecs).sort();
            }
          }
        } catch (err) {
          logger.warn("[ConfigurationService] Reconciling canonical sections failed:", err);
        }
      }

      // Canonical 10 Classes fallback: ensure Classes 1–10 if classes are still empty
      if (!config.academic.classes || config.academic.classes.length === 0) {
        config.academic.classes = Array.from({ length: 10 }, (_, i) => ({
          id: `cls_${i + 1}`,
          name: `Class ${i + 1}`,
          level: i < 5 ? "Primary" : (i < 8 ? "Middle" : "Secondary")
        }));
      }

      // T8: neutral default only when the tenant has no section data at
      // all. Never invent ["A","B","C"] — a tenant with 1–2 real sections
      // keeps exactly those.
      if (!config.academic.sectionNames || config.academic.sectionNames.length === 0) {
        config.academic.sectionNames = ["A"];
      }

      // Batch 4 item 1: the active version is whatever is stored. The
      // old code force-replaced any version < 5 with an invented
      // "Version 5 / System Principal / 15 Nov 2026" — fabricated
      // history presented as fact. Never invent a version here.

      // Batch 4 item 2: state comes from the stored configuration
      // only. The old code forced state="Published" (and
      // isConfigured=true) whenever a tenant profile or classes
      // existed — asserting publication without stored evidence.
    }

    const viewModel = mapConfigurationToViewModel(config);
    return viewModel;
  }

  async getConfigurationHistoryViewModel(tenantId: string, limit: number = 50): Promise<ConfigurationHistoryViewModel[]> {
    const historyDocs = await this.repo.getConfigurationHistory(tenantId, limit);
    if (!historyDocs || historyDocs.length === 0) return [];

    // Batch 4 item 1: history is real stored docs only. The old code
    // auto-backfilled invented "canonical versions 1–5" (fabricated
    // reasons/dates, createdBy "System Principal") whenever history
    // was empty AND wrote them to Firestore on this GET. Both are
    // removed: empty history returns [] and the page renders its
    // honest empty state; a GET never writes.
    //
    // Those fabricated docs were already written to production
    // Firestore (ids v_1_<tenantId> … v_5_<tenantId>). Exclude exactly
    // that canonical fabricated pattern at read time so invented
    // history stops displaying. The docs themselves are NOT deleted
    // here — removal from Firestore is an owner-approved data
    // deletion, pending that approval.
    const fabricatedIds = new Set([1, 2, 3, 4, 5].map((n) => `v_${n}_${tenantId}`));
    const realDocs = historyDocs.filter((doc: any) => {
      const createdBy = doc?.createdBy ?? doc?.version?.createdBy;
      return !(fabricatedIds.has(String(doc?.id ?? "")) && createdBy === "System Principal");
    });

    return mapHistory(realDocs as any);
  }

  async getConfigurationHistoryViewModelLegacy(tenantId: string): Promise<ConfigurationHistoryViewModel[]> {
    return this.getConfigurationHistoryViewModel(tenantId);
  }

  async loadConfiguration(tenantId: string): Promise<ConfigurationLoadResult> {
    try {
      const health = await this.healthService.checkHealth(tenantId);

      if (health.status === "NOT_CONFIGURED") {
        // T11: tenant existence via TenantRepository, never adminDb.
        try {
          const tenant = await this.crossModule.tenants.findById(tenantId, tenantId);
          if (tenant && ((tenant as unknown as LegacyTenantProfile).name || (tenant as unknown as LegacyTenantProfile).schoolName)) {
            const cfg = await this.getConfigurationViewModel(tenantId);
            return {
              status: "CONFIGURED",
              configuration: cfg,
              diagnostics: { ...health.diagnostics, isPublished: cfg?.state === "Published", tenantValid: true },
            };
          }
        } catch {
          // ignore error and proceed
        }

        return {
          status: "NOT_CONFIGURED",
          configuration: null,
          diagnostics: health.diagnostics,
          nextAction: health.nextAction,
        };
      }

      const config = await this.cache.getConfiguration(tenantId);
      if (config) {
        logger.info("CONFIGURATION_CACHE_HIT", { tenantId });
        return {
          status: health.status,
          configuration: config,
          diagnostics: health.diagnostics,
        };
      }

      const dbConfig = await this.repo.getConfiguration(tenantId);
      if (dbConfig) {
        await this.cache.setConfiguration(tenantId, dbConfig);
        logger.info("CONFIGURATION_LOADED", { tenantId });
      }

      return {
        status: health.status,
        configuration: dbConfig,
        diagnostics: health.diagnostics,
        nextAction: health.nextAction,
      };
    } catch (error) {
      logger.error("CONFIGURATION_LOAD_FAILED", {
        metadata: { tenantId, error: error instanceof Error ? error.message : String(error) },
      });
      return {
        status: "INVALID",
        configuration: null,
        diagnostics: {
          configExists: false,
          metadataExists: false,
          schoolProfileExists: false,
          academicStructureExists: false,
          isPublished: false,
          versionValid: false,
          tenantValid: false,
          schemaValid: false,
        },
        nextAction: "Contact support to resolve configuration issues",
      };
    }
  }

  async saveAndPublishConfiguration(input: WizardInput, tenantId: string, userId: string, userRole?: string): Promise<MasterSchoolConfiguration> {
    try {
      const health = await this.healthService.checkHealth(tenantId);
      if (!health.diagnostics.tenantValid) {
        // T7: an existing tenant reports repaired:false with reason
        // tenant_already_exists — that is a healthy tenant, not a failure.
        // Always recheck health after the repair attempt and only reject
        // when the recheck still says the tenant is invalid, carrying the
        // repair reason in the message so the cause is not hidden.
        const repairResult = await this.tenantService.provisionOrRepairTenant(tenantId, userId);
        const recheck = await this.healthService.checkHealth(tenantId);
        if (!recheck.diagnostics.tenantValid) {
          const reason = repairResult.reason ?? "unknown";
          logger.warn("CONFIGURATION_PUBLISH_TENANT_INVALID", { metadata: { tenantId, reason } });
          throw new ConfigurationValidationError(`Tenant ${tenantId} does not exist or is invalid (repair: ${reason}). Configuration cannot be published.`);
        }
      }

      const existing = await this.repo.getConfiguration(tenantId);
      const previousVersion = existing?.version.number || 0;
      const { schoolProfile, academicStructure } = input;
      // Optional fee/exam extras the wizard may carry (typed in WizardInputExtras).
      const wizardExtras = input as WizardInputExtras;

      const isAdmin = userRole === "admin" || userRole === "schoolAdmin" || isSuperAdmin(userRole);
      if (!isAdmin) {
        throw new ConfigurationValidationError("Configuration Write Violation: Only administrators can create or publish school configuration.");
      }

      if (!academicStructure || !academicStructure.grades || academicStructure.grades.length === 0) {
        throw new ConfigurationValidationError("Validation Failed: No classes/grades were generated.");
      }

      if (!academicStructure.allSubjects || academicStructure.allSubjects.length === 0) {
        throw new ConfigurationValidationError("Validation Failed: No subjects were found for the selected curriculum.");
      }

      const sectionNames: string[] = schoolProfile.sections?.length ? schoolProfile.sections : ["A"];

      const mappedClasses = academicStructure.grades.map((g: any) => ({
        id: g.id || `cls_${g.name}`,
        name: g.name,
        level: g.levelId || g.level || "general",
        subjects: g.schemeOfStudy?.subjects?.map((s: any) => s.name || s.subjectId) || []
      }));

      const newConfig: MasterSchoolConfiguration = {
        id: "current",
        tenantId: tenantId,
        state: "Draft",
        metadata: {
          tenantId: tenantId,
          schemaVersion: 2,
          configurationVersion: previousVersion + 1,
          // Next.js NODE_ENV is only development / production / test;
          // staging is never a NODE_ENV value, so production maps through
          // and everything else is development.
          environment: process.env.NODE_ENV === "production" ? "production" : "development",
          region: "default",
          timezone: "UTC",
          academicYearId: existing?.metadata.academicYearId || null,
          currentSnapshotId: null,
          isConfigured: false,
          configuredAt: undefined,
          configuredBy: undefined,
          lastModified: nowISO(),
        },
        version: createVersion(previousVersion + 1, userId, "Configured via Smart Setup Wizard"),
        school: {
          name: schoolProfile.name || "Untitled School",
          type: (schoolProfile.type as "Private" | "Government" | "Madrissa") || "Private",
          curriculumId: schoolProfile.curriculumId || "custom",
          boardName: schoolProfile.boardName || "Custom Board",
          country: schoolProfile.country || "PK",
        },
        academic: {
          levels: (academicStructure.levels || []).map((l: any) => l.id || l.name || l),
          classes: mappedClasses,
          sectionNames,
          subjects: (academicStructure.allSubjects || []).map((s: any) => s.name || s),
          requiredLabs: academicStructure.requiredLabs || [],
          requiredTeachers: academicStructure.requiredTeachers || {},
          departments: academicStructure.departments || [],
        },
        features: existing?.features || {
          ai: { enabled: true, version: "1.0", permissions: ["admin", "teacher"], beta: false, providers: ["gemini"], activeProvider: "gemini", quota: 1000 },
          library: { enabled: true, version: "1.0", permissions: ["admin", "teacher"], beta: false },
          transport: { enabled: false, version: "1.0", permissions: ["admin"], beta: false },
          fees: { enabled: true, version: "1.0", permissions: ["admin", "accountant"], beta: false },
          attendance: { enabled: true, version: "1.0", permissions: ["admin", "teacher"], beta: false },
          exams: { enabled: true, version: "1.0", permissions: ["admin", "teacher"], beta: false },
        },
      };

      const provisioning = await this.provisioningService.provisionFromConfiguration(tenantId, newConfig, userId);
      if (!provisioning.academicYearId) {
        throw new ConfigurationInvalidError("Configuration provisioning did not produce a current academic year");
      }

      newConfig.metadata.academicYearId = provisioning.academicYearId;
      newConfig.state = "Published";

      await this.repo.publishConfiguration(tenantId, newConfig, userId);
      await this.cache.invalidateConfiguration(tenantId);
      await this.cache.setConfiguration(tenantId, newConfig);

      // 100% Cross-Module Cascading Sync: Tenant Profile, Fee Structures, and Exam Terms
      // (T11: via repositories — the old code wrote all three via adminDb).
      try {
        // 1. Sync Tenant Profile metadata
        await this.crossModule.tenants.updateProfile(tenantId, {
          name: newConfig.school.name,
          schoolName: newConfig.school.name,
          academicYear: newConfig.metadata.academicYearId,
          academicYearId: newConfig.metadata.academicYearId,
          currency: wizardExtras.currency || "PKR",
          country: newConfig.school.country || "PK",
          updatedAt: new Date().toISOString(),
        });

        // 2. Sync Default Fee Structures / Heads
        const feeHeads = wizardExtras.feeCategories || ["Tuition Fee", "Admission Fee", "Exam Fee"];
        for (const headName of feeHeads) {
          const hName = typeof headName === "string" ? headName : headName?.name;
          if (!hName) continue;
          await this.crossModule.feeStructures.ensureFeeHead(tenantId, hName, wizardExtras.currency || "PKR");
        }

        // 3. Sync Default Exam Terms
        const examTerms = wizardExtras.examTerms || ["Mid-Term", "Final Term"];
        for (const term of examTerms) {
          const tName = typeof term === "string" ? term : term?.name;
          if (!tName) continue;
          await this.crossModule.examTerms.ensureExamTerm(tenantId, tName, newConfig.metadata.academicYearId);
        }
      } catch (cascadeErr) {
        logger.warn("[ConfigurationService] Cross-module sync non-fatal warning", {
          metadata: { tenantId, err: cascadeErr },
        });
      }

      eventBus.publish(EVENTS.SCHOOL_SETUP_COMPLETED, {
        tenantId,
        schoolName: newConfig.school.name,
        classesCount: newConfig.academic.classes.length,
        subjectsCount: newConfig.academic.subjects.length,
        createdBy: userId,
      }, tenantId);

      logger.info("CONFIGURATION_PUBLISHED", { tenantId, version: newConfig.version.number, userId });
      return newConfig;
    } catch (error) {
      if (error instanceof ConfigurationValidationError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.error("CONFIGURATION_SAVE_FAILED", {
        metadata: { tenantId, userId, error: message },
      });
      throw error;
    }
  }

  async getHealthStatus(tenantId: string): Promise<ConfigurationHealthResult> {
    return this.healthService.checkHealth(tenantId);
  }

  async createDefaultConfiguration(tenantId: string, userId: string): Promise<MasterSchoolConfiguration> {
    try {
      const defaultConfig = buildDefaultConfiguration(tenantId, userId);
      await this.repo.saveConfiguration(tenantId, defaultConfig);
      await this.cache.setConfiguration(tenantId, defaultConfig);

      logger.info("DEFAULT_CONFIGURATION_CREATED", { tenantId, userId });
      return defaultConfig;
    } catch (error) {
      logger.error("DEFAULT_CONFIGURATION_CREATION_FAILED", {
        metadata: { tenantId, userId, error: error instanceof Error ? error.message : String(error) },
      });
      throw new ConfigurationInvalidError(`Failed to create default configuration: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async getConfigurationForSetup(tenantId: string): Promise<SchoolConfigurationViewModel | null> {
    return this.getConfigurationViewModel(tenantId);
  }

  async getConfiguration(tenantId: string): Promise<MasterSchoolConfiguration | null> {
    return this.repo.getConfiguration(tenantId);
  }

  async saveConfiguration(tenantId: string, config: MasterSchoolConfiguration): Promise<void> {
    return this.repo.saveConfiguration(tenantId, config);
  }

  async checkForUpgrades(tenantId: string): Promise<UpgradeCheckResult> {
    const config = await this.getConfiguration(tenantId);
    if (!config) {
      throw new ConfigurationNotFoundError(tenantId);
    }
    return versionEngine.checkForUpgrades(config);
  }

  async upgradeCurriculum(tenantId: string, newVersionId: string, userId: string): Promise<MasterSchoolConfiguration> {
    const currentConfig = await this.getConfiguration(tenantId);
    if (!currentConfig) {
      throw new ConfigurationNotFoundError(tenantId);
    }

    const upgradePatch = await versionEngine.applyUpgrade(currentConfig, newVersionId);

    const updatedConfig: MasterSchoolConfiguration = {
      ...currentConfig,
      ...upgradePatch,
      version: {
        ...currentConfig.version,
        number: currentConfig.version.number + 1,
        reason: `Upgraded to Curriculum Version: ${newVersionId}`,
        publishedAt: new Date().toISOString(),
        publishedBy: userId,
      },
    };

    await this.saveConfiguration(tenantId, updatedConfig);
    return updatedConfig;
  }
}

export const configurationService = new ConfigurationService();
