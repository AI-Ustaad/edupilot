// Batch 4 item 2: school-setup Published state must derive from the
// stored configuration only. The service forced state="Published"
// whenever a tenant profile/classes existed, the default config
// asserted Published+configured with invented timestamps, the mapper
// defaulted to Version 5 / Published / 15 Nov 2026, and the page
// hardcoded stateLabel "Published".
import * as fs from "fs";
import * as path from "path";
import { ConfigurationService } from "@/services/configuration.service";
import { mapConfigurationToViewModel } from "@/lib/mappers/configuration.viewmodel.mapper";

const TENANT = "tenant-state-honesty";

function serviceWith(config: any, tenant: any = { id: TENANT, name: "Tenant School" }) {
  const repoMock: any = { getConfiguration: jest.fn().mockResolvedValue(config) };
  const cacheMock: any = {
    getConfiguration: jest.fn().mockResolvedValue(null),
    setConfiguration: jest.fn().mockResolvedValue(undefined),
  };
  const crossModule: any = {
    tenants: { findById: jest.fn().mockResolvedValue(tenant) },
    sections: {
      listRawByTenant: jest.fn().mockResolvedValue([]),
      reconcileSectionMatrix: jest.fn().mockResolvedValue([]),
    },
    feeStructures: {},
    examTerms: {},
  };
  return new ConfigurationService(
    repoMock,
    cacheMock,
    { checkHealth: jest.fn() } as any,
    undefined as any,
    undefined as any,
    crossModule
  );
}

function storedConfig(state: string) {
  return {
    id: "current",
    tenantId: TENANT,
    state,
    metadata: { tenantId: TENANT, isConfigured: state === "Published" },
    version: { id: "v_2", number: 2, createdBy: "admin1", createdAt: "2026-12-01T10:00:00.000Z", publishedAt: "2026-12-01T10:00:00.000Z", reason: "Setup", checksum: "x" },
    school: { name: "Stored School", type: "Private", boardName: "Board", country: "PK" },
    academic: { levels: [], classes: [{ id: "cls_1", name: "Class 1", level: "Primary" }], sectionNames: ["A"], subjects: [], requiredLabs: [], requiredTeachers: {} },
    features: {},
  };
}

describe("configuration state honesty (batch 4 item 2)", () => {
  it("stored Draft stays Draft even though tenant profile and classes exist", async () => {
    const vm = await serviceWith(storedConfig("Draft")).getConfigurationViewModel(TENANT);
    expect(vm!.state).toBe("Draft");
    expect(vm!.stateLabel).toBe("Draft");
  });

  it("stored Published stays Published with its real version/date", async () => {
    const vm = await serviceWith(storedConfig("Published")).getConfigurationViewModel(TENANT);
    expect(vm!.state).toBe("Published");
    expect(vm!.stateLabel).toBe("Published");
    expect(vm!.versionNumber).toBe(2);
    expect(vm!.versionLabel).toBe("Version 2");
    expect(vm!.completionLabel).toBe("Completed December 1, 2026");
  });

  it("no stored configuration is honest Draft with no invented version/date", async () => {
    const vm = await serviceWith(null).getConfigurationViewModel(TENANT);
    expect(vm!.state).toBe("Draft");
    expect(vm!.stateLabel).toBe("Draft");
    expect(vm!.versionNumber).toBe(0);
    expect(vm!.versionLabel).toBe("Not recorded");
    expect(vm!.publishedAt).toBe("");
    expect(vm!.completionLabel).toBe("Not recorded");
  });

  it("mapper never defaults to Published / Version 5 / a fabricated date", () => {
    const vm = mapConfigurationToViewModel({ id: "x", tenantId: TENANT } as any);
    expect(vm!.state).toBe("Draft");
    expect(vm!.versionNumber).toBe(0);
    expect(vm!.publishedAt).toBe("");
    expect(vm!.completionLabel).toBe("Not recorded");
  });

  it("school-setup page does not hardcode Published state", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "app/(protected)/admin/school-setup/page.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/stateLabel:\s*"Published"/);
    expect(src).not.toMatch(/state:\s*"Published"/);
    expect(src).toContain("stateLabel: base.stateLabel");
  });
});
