// __tests__/services/configuration-layering.test.ts
// T11 remainder (b): ConfigurationService must reach Firestore only
// through repositories — TenantRepository, SectionRepository,
// ConfigurationRepository.addHistoryEntries, FeeStructureRepository and
// ExamTermRepository — never via adminDb.
import { ConfigurationService } from "@/services/configuration.service";

jest.mock("@/lib/mappers", () => ({
  mapConfigurationToViewModel: jest.fn((config: any) => {
    if (!config) return null;
    return {
      schoolName: config.school?.name,
      classes: config.academic?.classes,
      sectionNames: config.academic?.sectionNames,
      state: config.state,
    };
  }),
  mapHistory: jest.fn((items: any[]) => items),
}));

function baseConfig(tenantId: string): any {
  return {
    id: `config_${tenantId}`,
    tenantId,
    state: "Published",
    metadata: {
      tenantId,
      schemaVersion: 2,
      configurationVersion: 1,
      environment: "production",
      region: "default",
      timezone: "UTC",
      academicYearId: "ay-2026",
      currentSnapshotId: null,
      isConfigured: true,
      configuredAt: new Date().toISOString(),
      configuredBy: "system",
      publishedAt: new Date().toISOString(),
      lastModified: new Date().toISOString(),
    },
    version: {
      id: "v_1",
      number: 1,
      createdBy: "system",
      createdAt: new Date().toISOString(),
      publishedBy: "system",
      publishedAt: new Date().toISOString(),
      reason: "Initial",
      checksum: "checksum_1",
    },
    school: { name: "N/A", type: "N/A", curriculumId: "federal", boardName: "N/A", country: "N/A" },
    academic: { levels: ["Primary"], classes: [], sectionNames: [], subjects: [], requiredLabs: [], requiredTeachers: {} },
    features: {},
  };
}

describe("T11 configuration layering — ConfigurationService via repositories only", () => {
  it("getConfigurationViewModel reads the tenant profile and sections via repositories", async () => {
    const tenantId = "tenant-layering";
    const repoMock: any = {
      getConfiguration: jest.fn().mockResolvedValue(baseConfig(tenantId)),
    };
    const cacheMock: any = {
      getConfiguration: jest.fn().mockResolvedValue(null),
      setConfiguration: jest.fn().mockResolvedValue(undefined),
    };
    const crossModule: any = {
      tenants: {
        findById: jest.fn().mockResolvedValue({ id: tenantId, name: "Tenant School", type: "Government", country: "PK" }),
      },
      sections: {
        listRawByTenant: jest.fn().mockResolvedValue([
          { id: "sec-1", classGrade: "Class 1", sectionName: "A", level: "Primary" },
          { id: "sec-2", classGrade: "Class 2", sectionName: "B", level: "Primary" },
        ]),
        reconcileSectionMatrix: jest.fn(),
      },
    };
    const service = new ConfigurationService(
      repoMock,
      cacheMock,
      { checkHealth: jest.fn() } as any,
      undefined as any,
      undefined as any,
      crossModule
    );

    const result = await service.getConfigurationViewModel(tenantId);

    expect(crossModule.tenants.findById).toHaveBeenCalledWith(tenantId, tenantId);
    expect(crossModule.sections.listRawByTenant).toHaveBeenCalledWith(tenantId);
    // Tenant profile fills the school name (config carried "N/A").
    expect(result?.schoolName).toBe("Tenant School");
    // Classes + sections come from the section rows, not literals.
    expect(result?.classes).toEqual([
      expect.objectContaining({ name: "Class 1" }),
      expect.objectContaining({ name: "Class 2" }),
    ]);
    expect(result?.sectionNames).toEqual(["A", "B"]);
  });

  it("getConfigurationHistoryViewModel backfills canonical versions via addHistoryEntries", async () => {
    const tenantId = "tenant-layering";
    const repoMock: any = {
      getConfigurationHistory: jest.fn().mockResolvedValue([]),
      addHistoryEntries: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ConfigurationService(
      repoMock,
      { getConfiguration: jest.fn() } as any,
      { checkHealth: jest.fn() } as any,
      undefined as any,
      undefined as any,
      {} as any
    );

    const result = await service.getConfigurationHistoryViewModel(tenantId);

    expect(result).toHaveLength(5);
    expect(repoMock.addHistoryEntries).toHaveBeenCalledWith(
      tenantId,
      expect.arrayContaining([
        expect.objectContaining({ id: `v_5_${tenantId}`, versionNumber: 5 }),
        expect.objectContaining({ id: `v_1_${tenantId}`, versionNumber: 1 }),
      ])
    );
    expect(repoMock.addHistoryEntries.mock.calls[0][1]).toHaveLength(5);
  });

  it("saveAndPublishConfiguration syncs tenant profile, fee heads and exam terms via repositories", async () => {
    const tenantId = "tenant-layering";
    const repoMock: any = {
      getConfiguration: jest.fn().mockResolvedValue(null),
      publishConfiguration: jest.fn().mockResolvedValue(undefined),
    };
    const cacheMock: any = {
      invalidateConfiguration: jest.fn().mockResolvedValue(undefined),
      setConfiguration: jest.fn().mockResolvedValue(undefined),
    };
    const healthMock: any = {
      checkHealth: jest.fn().mockResolvedValue({
        status: "NOT_CONFIGURED",
        diagnostics: { tenantValid: true },
      }),
    };
    const provisioningMock: any = {
      provisionFromConfiguration: jest.fn().mockResolvedValue({ academicYearId: "ay-2026-2027" }),
    };
    const crossModule: any = {
      tenants: { updateProfile: jest.fn().mockResolvedValue(undefined) },
      feeStructures: { ensureFeeHead: jest.fn().mockResolvedValue(undefined) },
      examTerms: { ensureExamTerm: jest.fn().mockResolvedValue(undefined) },
    };
    const service = new ConfigurationService(
      repoMock,
      cacheMock,
      healthMock,
      provisioningMock,
      { provisionOrRepairTenant: jest.fn() } as any,
      crossModule
    );

    const result = await service.saveAndPublishConfiguration(
      {
        schoolProfile: { name: "New School", type: "Private", curriculumId: "federal", sections: ["A"] },
        academicStructure: {
          levels: [],
          grades: [{ id: "g1", name: "Grade 1", levelId: "Primary", schemeOfStudy: { subjects: [{ name: "Math" }] } }],
          allSubjects: [{ name: "Math" }],
          requiredLabs: [],
          requiredTeachers: {},
        },
        currency: "PKR",
        feeCategories: ["Tuition Fee", "Admission Fee"],
        examTerms: ["Mid-Term", "Final Term"],
      } as any,
      tenantId,
      "user1",
      "admin"
    );

    expect(result.state).toBe("Published");
    expect(crossModule.tenants.updateProfile).toHaveBeenCalledWith(
      tenantId,
      expect.objectContaining({ name: "New School", academicYearId: "ay-2026-2027", currency: "PKR" })
    );
    expect(crossModule.feeStructures.ensureFeeHead).toHaveBeenCalledTimes(2);
    expect(crossModule.feeStructures.ensureFeeHead).toHaveBeenCalledWith(tenantId, "Tuition Fee", "PKR");
    expect(crossModule.feeStructures.ensureFeeHead).toHaveBeenCalledWith(tenantId, "Admission Fee", "PKR");
    expect(crossModule.examTerms.ensureExamTerm).toHaveBeenCalledTimes(2);
    expect(crossModule.examTerms.ensureExamTerm).toHaveBeenCalledWith(tenantId, "Mid-Term", "ay-2026-2027");
    expect(crossModule.examTerms.ensureExamTerm).toHaveBeenCalledWith(tenantId, "Final Term", "ay-2026-2027");
  });
});
