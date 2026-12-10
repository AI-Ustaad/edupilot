import { TenantRepository } from "@/repositories/tenant.repository";
import { TenantSetupRepository } from "@/repositories/tenant-setup.repository";
import { SectionRepository } from "@/repositories/section.repository";
import { AcademicYearRepository } from "@/repositories/academic-year.repository";
import { deriveAcademicYearName } from "@/lib/utils/academic-year";
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { UserRepository } from "@/repositories/user.repository";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import type { ITenantService, TenantRepairResult } from "@/interfaces/ITenantService";

export interface SchoolSetupInput {
  schoolName: string;
  type?: string;
  curriculum?: string;
  classes: any[];
  subjects: string[];
  userId: string;
}

export class TenantService implements ITenantService {
  private tenantRepo: TenantRepository;
  private sectionRepo: SectionRepository;
  private setupRepo: TenantSetupRepository;
  private academicYearRepo: AcademicYearRepository;
  private configRepo: ConfigurationRepository;
  private userRepo: UserRepository;

  constructor() {
    this.tenantRepo = new TenantRepository();
    this.sectionRepo = new SectionRepository();
    this.setupRepo = new TenantSetupRepository();
    this.academicYearRepo = new AcademicYearRepository();
    this.configRepo = new ConfigurationRepository();
    this.userRepo = new UserRepository();
  }

  async setupSchool(input: SchoolSetupInput): Promise<{ tenantId: string; academicYearId?: string }> {
    const { schoolName, type, curriculum, classes, subjects, userId } = input;
    const tenantId = userId.startsWith("tenant_") ? userId : `tenant_${userId}`;

    await this.setupRepo.setupSchool({
      userId,
      tenantId,
      schoolName,
      type,
      curriculum,
      classes,
      subjects,
    });

    eventBus.publish(EVENTS.SCHOOL_SETUP_COMPLETED, {
      tenantId,
      schoolName,
      classesCount: classes.length,
      subjectsCount: subjects.length,
      createdBy: userId,
    }, tenantId);

    return { tenantId };
  }

  async provisionOrRepairTenant(tenantId: string, userId: string): Promise<TenantRepairResult> {
    const exists = await this.tenantRepo.verifyTenantExists(tenantId);
    if (exists) {
      return { repaired: false, reason: "tenant_already_exists" };
    }

    // T7: load the configuration first — the user counts as associated if
    // they are the one who configured the school, even when their
    // users/{uid}.tenantId does not (yet) match.
    const config = await this.configRepo.getConfiguration(tenantId);
    if (!config) {
      logger.warn("TENANT_REPAIR_REJECTED_CONFIG_MISSING", { tenantId, userId });
      return { repaired: false, reason: "config_missing" };
    }

    const isConfigOwner =
      config.metadata?.configuredBy === userId ||
      config.version?.createdBy === userId;

    const userAssociated =
      isConfigOwner ||
      (await this.tenantRepo.verifyUserTenantAssociation(userId, tenantId));
    if (!userAssociated) {
      logger.warn("TENANT_REPAIR_REJECTED_USER_NOT_ASSOCIATED", { tenantId, userId });
      return { repaired: false, reason: "user_not_associated" };
    }

    if (!config.school?.name || !config.school?.curriculumId || !config.school?.type) {
      logger.warn("TENANT_REPAIR_REJECTED_CONFIG_MALFORMED", { tenantId, userId });
      return { repaired: false, reason: "config_malformed" };
    }

    const bestCreatedAt =
      config.version?.createdAt ||
      config.metadata?.configuredAt ||
      config.metadata?.lastModified ||
      new Date().toISOString();

    const originalOwnerId =
      config.metadata?.configuredBy ||
      config.version?.createdBy;

    await this.tenantRepo.restoreTenant(tenantId, {
      name: config.school.name,
      type: config.school.type,
      curriculum: config.school.curriculumId,
      ownerId: originalOwnerId,
      status: "active",
      createdAt: bestCreatedAt,
      updatedAt: new Date().toISOString(),
    });

    // T7: after a successful restore, make the user's users/{uid}.tenantId
    // match so later association checks pass without the owner fallback.
    // A missing user document is not fabricated here; the repair itself
    // still stands and the miss is only logged.
    const associationEnsured = await this.userRepo.ensureTenantAssociation(userId, tenantId);
    if (!associationEnsured) {
      logger.warn("TENANT_REPAIR_USER_ASSOCIATION_NOT_ENSURED", { tenantId, userId });
    }

    logger.info("TENANT_REPAIRED", { tenantId, userId, reason: "tenant_restored_from_configuration" });
    return { repaired: true, reason: "tenant_restored_from_configuration" };
  }

  async initializeAcademicYear(tenantId: string, userId: string): Promise<string> {
    // T2: the initial year is derived via the single source of truth (April
    // session start) — Jan–Mar belongs to the previous April's session.
    const ayName = deriveAcademicYearName(new Date());
    const startYear = Number(ayName.slice(0, 4));
    const ayId = await this.academicYearRepo.create({
      name: ayName,
      startDate: `${startYear}-04-01`,
      endDate: `${startYear + 1}-03-31`,
      isCurrent: true,
      tenantId,
      createdBy: userId,
    }, tenantId);

    return ayId;
  }
}
