// lib/mappers/configuration.viewmodel.mapper.ts
import { MasterSchoolConfiguration, ConfigurationState } from "@/types/configuration";
import { SchoolConfigurationViewModel } from "@/types/viewmodels/school-configuration.viewmodel";
import { mapSchoolProfile } from "./school-profile.mapper";
import { mapAcademic } from "./academic.mapper";

/**
 * Batch 5: derive the configuration state label from stored evidence
 * only. Live after PR #119 the status card showed "Current State:
 * N/A" beside real publish history (Version 5, "Published via Smart
 * Setup Wizard") because the API serves the raw stored configuration
 * (no stateLabel field) whenever health is CONFIGURED, and the stored
 * document itself may carry no `state` even though it was published.
 *
 * Evidence, in order:
 * 1. a stored state value — used as-is;
 * 2. a stored publishedAt timestamp — the configuration was published;
 * 3. the latest history entry being a publish event.
 * No evidence at all returns null so callers can show an honest
 * "Not recorded" instead of inventing a state.
 */
export interface ConfigurationStateEvidence {
  state?: string | null;
  publishedAt?: string | null;
  latestHistoryReason?: string | null;
}

const KNOWN_STATES: ConfigurationState[] = [
  "Draft",
  "Validated",
  "Published",
  "Locked",
  "Archived",
];

export function deriveConfigurationState(
  evidence: ConfigurationStateEvidence
): { state: ConfigurationState; stateLabel: string } | null {
  const storedState = typeof evidence.state === "string" ? evidence.state.trim() : "";
  if (storedState) {
    const known = KNOWN_STATES.find(
      (s) => s.toLowerCase() === storedState.toLowerCase()
    );
    return {
      // Unknown stored values still display verbatim as the label;
      // the typed state falls back to Draft rather than inventing one.
      state: known || "Draft",
      stateLabel: known || storedState.charAt(0).toUpperCase() + storedState.slice(1),
    };
  }

  const publishedAt = evidence.publishedAt ? new Date(evidence.publishedAt) : null;
  const hasPublishedAt = !!publishedAt && !Number.isNaN(publishedAt.getTime());
  const latestIsPublish =
    typeof evidence.latestHistoryReason === "string" &&
    /publish/i.test(evidence.latestHistoryReason);

  if (hasPublishedAt || latestIsPublish) {
    return { state: "Published", stateLabel: "Published" };
  }

  return null;
}

/** Long-form date label ("August 24, 2026") or honest "Not recorded". */
export function formatPublishedDateLabel(raw: string | null | undefined): string {
  if (!raw) return "Not recorded";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "Not recorded";
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function mapConfigurationToViewModel(config: MasterSchoolConfiguration | null | undefined): SchoolConfigurationViewModel | null {
  if (!config) return null;

  const profile = mapSchoolProfile(config);
  const academic = mapAcademic(config);

  // Batch 4 item 2: honest defaults only. The old mapper invented
  // Version 5, state "Published", and a 15 Nov 2026 published date
  // whenever stored values were absent.
  const versionNum = Number(config.version?.number) > 0 ? Number(config.version?.number) : 0;
  const rawPublishedAt = config.version?.publishedAt || config.metadata?.publishedAt;
  const parsedPublishedAt = rawPublishedAt ? new Date(rawPublishedAt) : null;
  const publishedAt =
    parsedPublishedAt && !Number.isNaN(parsedPublishedAt.getTime()) ? String(rawPublishedAt) : "";
  // Batch 5: stored state wins; a stored publishedAt is publish
  // evidence; with neither, Draft remains the honest mapper default
  // for a master-format document that was never published.
  const derived = deriveConfigurationState({ state: config.state, publishedAt });
  const state = derived?.state || "Draft";
  const stateLabel = derived?.stateLabel || "Draft";

  return {
    id: config.id || "current_config",
    isLoading: false,
    hasErrors: false,

    state: state,
    stateLabel: stateLabel,

    ...profile,

    ...academic,

    versionNumber: versionNum,
    versionLabel: versionNum > 0 ? `Version ${versionNum}` : "Not recorded",
    publishedAt: publishedAt,
    // Batch 5: the status card label is "Published At", so the value
    // is the date alone — no "Completed " prefix.
    completionLabel: formatPublishedDateLabel(publishedAt),

    enabledFeatures: Object.keys(config.features || {}).filter(key => config.features?.[key as keyof typeof config.features]?.enabled),
  };
}
