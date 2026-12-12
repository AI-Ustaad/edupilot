// Batch 5: school-setup status-card state label derives from stored
// evidence only. Live after PR #119: history correctly showed real
// Version 5..1 "Published via Smart Setup Wizard" entries, but the
// status card showed "Current State: N/A" (API serves the raw stored
// configuration, which has no stateLabel, when health is CONFIGURED)
// and "Published At: Completed August 24, 2026" (prefix + date).
import * as fs from "fs";
import * as path from "path";
import {
  deriveConfigurationState,
  formatPublishedDateLabel,
  mapConfigurationToViewModel,
} from "@/lib/mappers/configuration.viewmodel.mapper";

const TENANT = "tenant-state-label";

describe("deriveConfigurationState (batch 5)", () => {
  it("stored state wins as-is", () => {
    expect(deriveConfigurationState({ state: "Draft" })).toEqual({
      state: "Draft",
      stateLabel: "Draft",
    });
    expect(
      deriveConfigurationState({ state: "Published", publishedAt: "2026-08-24T00:00:00.000Z" })
    ).toEqual({ state: "Published", stateLabel: "Published" });
    // Stored Draft is not overridden by an older publishedAt.
    expect(
      deriveConfigurationState({ state: "Draft", publishedAt: "2026-08-24T00:00:00.000Z" })
    ).toEqual({ state: "Draft", stateLabel: "Draft" });
  });

  it("publishedAt-only evidence derives Published", () => {
    expect(
      deriveConfigurationState({ publishedAt: "2026-08-24T09:00:00.000Z" })
    ).toEqual({ state: "Published", stateLabel: "Published" });
    expect(
      deriveConfigurationState({ state: "", publishedAt: "2026-08-24T09:00:00.000Z" })
    ).toEqual({ state: "Published", stateLabel: "Published" });
  });

  it("latest history publish event derives Published", () => {
    expect(
      deriveConfigurationState({ latestHistoryReason: "Published via Smart Setup Wizard" })
    ).toEqual({ state: "Published", stateLabel: "Published" });
  });

  it("no evidence returns null (caller shows Not recorded, never invented Published)", () => {
    expect(deriveConfigurationState({})).toBeNull();
    expect(deriveConfigurationState({ state: null, publishedAt: null })).toBeNull();
    expect(deriveConfigurationState({ publishedAt: "not-a-date" })).toBeNull();
    expect(
      deriveConfigurationState({ latestHistoryReason: "Academic Structure Setup" })
    ).toBeNull();
  });
});

describe("formatPublishedDateLabel (batch 5)", () => {
  it("returns the date alone, no Completed prefix", () => {
    expect(formatPublishedDateLabel("2026-08-24T09:00:00.000Z")).toBe("August 24, 2026");
  });

  it("missing or invalid date is honest Not recorded", () => {
    expect(formatPublishedDateLabel(undefined)).toBe("Not recorded");
    expect(formatPublishedDateLabel(null)).toBe("Not recorded");
    expect(formatPublishedDateLabel("")).toBe("Not recorded");
    expect(formatPublishedDateLabel("garbage")).toBe("Not recorded");
  });
});

describe("mapper state derivation (batch 5)", () => {
  function configWithoutState(publishedAt?: string) {
    return {
      id: "current",
      tenantId: TENANT,
      metadata: { tenantId: TENANT, publishedAt },
      version: {
        id: "v_5",
        number: 5,
        createdBy: "admin1",
        createdAt: "2026-08-24T09:00:00.000Z",
        publishedAt,
        reason: "Published via Smart Setup Wizard",
        checksum: "x",
      },
      school: { name: "Stored School", type: "Private", boardName: "Board", country: "PK" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [], requiredLabs: [], requiredTeachers: {} },
      features: {},
    } as any;
  }

  it("no stored state but stored publishedAt → Published, date alone", () => {
    const vm = mapConfigurationToViewModel(configWithoutState("2026-08-24T09:00:00.000Z"));
    expect(vm!.state).toBe("Published");
    expect(vm!.stateLabel).toBe("Published");
    expect(vm!.versionLabel).toBe("Version 5");
    expect(vm!.completionLabel).toBe("August 24, 2026");
  });

  it("no state and no publishedAt → honest Draft, Not recorded date", () => {
    const vm = mapConfigurationToViewModel(configWithoutState(undefined));
    expect(vm!.state).toBe("Draft");
    expect(vm!.stateLabel).toBe("Draft");
    expect(vm!.completionLabel).toBe("Not recorded");
  });
});

describe("school-setup page derivation wiring (batch 5)", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "app/(protected)/admin/school-setup/page.tsx"),
    "utf8"
  );

  it("derives state label from stored evidence with Not recorded fallback", () => {
    expect(src).toContain("deriveConfigurationState({");
    expect(src).toContain("latestHistoryReason: latestHistory?.reason");
    expect(src).toContain('derivedState?.stateLabel ?? base.stateLabel ?? "Not recorded"');
    expect(src).not.toMatch(/stateLabel:\s*"Published"/);
  });

  it("Published At value is the date alone (no Completed prefix)", () => {
    expect(src).not.toContain("Completed ${");
    expect(src).toContain("formatPublishedDateLabel(storedPublishedAt)");
  });
});
