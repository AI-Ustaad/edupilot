// lib/mappers/configuration.viewmodel.mapper.ts
import { MasterSchoolConfiguration } from "@/types/configuration";
import { SchoolConfigurationViewModel } from "@/types/viewmodels/school-configuration.viewmodel";
import { mapSchoolProfile } from "./school-profile.mapper";
import { mapAcademic } from "./academic.mapper";

export function mapConfigurationToViewModel(config: MasterSchoolConfiguration | null | undefined): SchoolConfigurationViewModel | null {
  if (!config) return null;

  const profile = mapSchoolProfile(config);
  const academic = mapAcademic(config);

  // Batch 4 item 2: honest defaults only. The old mapper invented
  // Version 5, state "Published", and a 15 Nov 2026 published date
  // whenever stored values were absent.
  const versionNum = Number(config.version?.number) > 0 ? Number(config.version?.number) : 0;
  const state = config.state || "Draft";
  const rawPublishedAt = config.version?.publishedAt || config.metadata?.publishedAt;
  const parsedPublishedAt = rawPublishedAt ? new Date(rawPublishedAt) : null;
  const publishedAt =
    parsedPublishedAt && !Number.isNaN(parsedPublishedAt.getTime()) ? String(rawPublishedAt) : "";

  return {
    id: config.id || "current_config",
    isLoading: false,
    hasErrors: false,

    state: state,
    stateLabel: state.charAt(0).toUpperCase() + state.slice(1),

    ...profile,

    ...academic,

    versionNumber: versionNum,
    versionLabel: versionNum > 0 ? `Version ${versionNum}` : "Not recorded",
    publishedAt: publishedAt,
    completionLabel: publishedAt
      ? `Completed ${new Date(publishedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`
      : "Not recorded",

    enabledFeatures: Object.keys(config.features || {}).filter(key => config.features?.[key as keyof typeof config.features]?.enabled),
  };
}
