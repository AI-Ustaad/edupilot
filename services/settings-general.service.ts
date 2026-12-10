// services/settings-general.service.ts
import { SettingsRepository } from "@/repositories/settings.repository";
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { ConfigurationCacheService } from "@/services/configuration-cache.service";
import type { ISettingsRepository } from "@/interfaces/ISettingsRepository";
import type { MasterSchoolConfiguration } from "@/types/configuration";

export class SettingsGeneralService {
  private repository: ISettingsRepository;
  private configRepo: ConfigurationRepository;
  private cache: ConfigurationCacheService;

  constructor(
    repository?: ISettingsRepository,
    configRepo?: ConfigurationRepository,
    cache?: ConfigurationCacheService
  ) {
    this.repository = repository ?? new SettingsRepository();
    this.configRepo = configRepo ?? new ConfigurationRepository();
    this.cache = cache ?? new ConfigurationCacheService();
  }

  async getGeneral(tenantId: string): Promise<Record<string, any> | null> {
    const legacy = await this.repository.getGeneral(tenantId);
    const master = await this.configRepo.getConfiguration(tenantId);

    if (!master && !legacy) {
      // T6: no stored data — neutral defaults only. Never invent a real
      // school's name, city, address or board for a new tenant.
      return {
        schoolName: "Your School",
        schoolType: "",
        affiliation: "",
        country: "PK",
        address: "",
        city: "",
        province: "",
        levels: ["Primary", "Middle", "High"],
        classes: Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`),
        subjects: ["Urdu", "English", "Mathematics", "General Science", "Islamiyat", "Pakistan Studies"],
        // T8: neutral default only — never invent ["A","B","C"] for a
        // tenant that has not configured sections.
        defaultSections: ["A"],
      };
    }

    if (!master) {
      return {
        schoolName: "Your School",
        schoolType: "",
        affiliation: "",
        country: "PK",
        address: "",
        city: "",
        province: "",
        ...(legacy || {}),
      };
    }

    // Merge master configuration with legacy settings, letting master take precedence for core fields
    // Legacy master configs may carry a nested contact block.
    const masterWithContact = master as MasterSchoolConfiguration & {
      contact?: { address?: string; city?: string; state?: string };
    };
    return {
      ...(legacy || {}),
      schoolName: master.school?.name || legacy?.schoolName || "Your School",
      schoolType: master.school?.type || legacy?.schoolType || "",
      affiliation: master.school?.boardName || legacy?.affiliation || "",
      country: master.school?.country || legacy?.country || "PK",
      address: legacy?.address || masterWithContact?.contact?.address || "",
      city: legacy?.city || masterWithContact?.contact?.city || "",
      province: legacy?.province || masterWithContact?.contact?.state || "",
      levels: master.academic?.levels || legacy?.levels || [],
      classes: master.academic?.classes || legacy?.classes || [],
      subjects: master.academic?.subjects || legacy?.subjects || [],
      defaultSections: master.academic?.sectionNames || legacy?.defaultSections || ["A"],
    };
  }

  async updateGeneral(tenantId: string, data: Record<string, any>): Promise<void> {
    // 1. Dual-write to legacy settings/general for backward compatibility
    await this.repository.updateGeneral(tenantId, data);

    // 2. Propagate updates to MasterSchoolConfiguration in configurations collection
    const master = await this.configRepo.getConfiguration(tenantId);
    if (master) {
      if (data.schoolName !== undefined) master.school.name = data.schoolName;
      if (data.schoolType !== undefined) master.school.type = data.schoolType;
      if (data.affiliation !== undefined) master.school.boardName = data.affiliation;
      if (data.country !== undefined) master.school.country = data.country;
      if (data.classes && Array.isArray(data.classes)) master.academic.classes = data.classes;
      if (data.subjects && Array.isArray(data.subjects)) master.academic.subjects = data.subjects;
      if (data.levels && Array.isArray(data.levels)) master.academic.levels = data.levels;
      if (data.defaultSections && Array.isArray(data.defaultSections)) {
        master.academic.sectionNames = data.defaultSections;
      }

      master.metadata.lastModified = new Date().toISOString();
      await this.configRepo.saveConfiguration(tenantId, master);
    }

    // 3. Invalidate configuration cache so all modules immediately see new config
    await this.cache.invalidateConfiguration(tenantId);
  }
}
