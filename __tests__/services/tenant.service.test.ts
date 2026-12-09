import { TenantService } from "@/services/tenant.service";
import { TenantRepository } from "@/repositories/tenant.repository";
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { UserRepository } from "@/repositories/user.repository";

jest.mock("@/repositories/tenant.repository");
jest.mock("@/repositories/configuration.repository");
jest.mock("@/repositories/user.repository");
jest.mock("@/lib/logger/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

describe("TenantService.provisionOrRepairTenant", () => {
  let service: TenantService;
  let mockTenantRepo: jest.Mocked<TenantRepository>;
  let mockConfigRepo: jest.Mocked<ConfigurationRepository>;
  let mockUserRepo: jest.Mocked<UserRepository>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTenantRepo = new TenantRepository() as jest.Mocked<TenantRepository>;
    mockConfigRepo = new ConfigurationRepository() as jest.Mocked<ConfigurationRepository>;
    mockUserRepo = new UserRepository() as jest.Mocked<UserRepository>;
    mockUserRepo.ensureTenantAssociation.mockResolvedValue(true);
    service = new TenantService();
    (service as any).tenantRepo = mockTenantRepo;
    (service as any).configRepo = mockConfigRepo;
    (service as any).userRepo = mockUserRepo;
  });

  test("should return no-op when tenant document already exists", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(true);

    const result = await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(result.repaired).toBe(false);
    expect(result.reason).toBe("tenant_already_exists");
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalled();
  });

  test("should repair tenant when user owns it and config is valid", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z", configuredBy: "original_owner" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "original_owner" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(result.repaired).toBe(true);
    expect(result.reason).toBe("tenant_restored_from_configuration");
    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      name: "Legacy School",
      type: "Private",
      curriculum: "federal",
      ownerId: "original_owner",
      status: "active",
    }));
    // T7: after a successful restore the user's users/{uid}.tenantId is
    // ensured so later association checks pass without the owner fallback.
    expect(mockUserRepo.ensureTenantAssociation).toHaveBeenCalledWith("user_abc", "tenant_123");
  });

  test("should preserve original ownership from configuration, not the requesting user", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z", configuredBy: "configuring_user" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "version_creator" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "requesting_user");

    expect(result.repaired).toBe(true);
    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      ownerId: "configuring_user",
    }));
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      ownerId: "requesting_user",
    }));
  });

  test("should fall back to version.createdBy when metadata.configuredBy is absent", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "version_creator" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "requesting_user");

    expect(result.repaired).toBe(true);
    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      ownerId: "version_creator",
    }));
  });

  test("should reject repair when user is not associated with tenantId", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(false);
    // T7: the configuration is loaded before the association check, so a
    // config owned by someone else must be present for this path to be
    // reached with reason user_not_associated (no config -> config_missing).
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z", configuredBy: "someone_else" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "someone_else" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(result.repaired).toBe(false);
    expect(result.reason).toBe("user_not_associated");
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalled();
    expect(mockUserRepo.ensureTenantAssociation).not.toHaveBeenCalled();
  });

  test("T7: should repair when user is not associated but is the config owner (metadata.configuredBy)", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(false);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z", configuredBy: "config_owner" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "config_owner" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "config_owner");

    expect(result.repaired).toBe(true);
    expect(result.reason).toBe("tenant_restored_from_configuration");
    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      name: "Legacy School",
      ownerId: "config_owner",
      status: "active",
    }));
    expect(mockUserRepo.ensureTenantAssociation).toHaveBeenCalledWith("config_owner", "tenant_123");
  });

  test("T7: should repair when user is not associated but is the config owner (version.createdBy fallback)", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(false);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "version_creator" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "version_creator");

    expect(result.repaired).toBe(true);
    expect(result.reason).toBe("tenant_restored_from_configuration");
    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith("tenant_123", expect.objectContaining({
      ownerId: "version_creator",
    }));
    expect(mockUserRepo.ensureTenantAssociation).toHaveBeenCalledWith("version_creator", "tenant_123");
  });

  test("T7: should reject repair when user is neither associated nor the config owner", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(false);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Legacy School", type: "Private", curriculumId: "federal", boardName: "FBISE", country: "PK" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, lastModified: "2026-01-01T00:00:00Z", configuredBy: "original_owner" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "original_owner" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "stranger");

    expect(result.repaired).toBe(false);
    expect(result.reason).toBe("user_not_associated");
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalled();
    expect(mockUserRepo.ensureTenantAssociation).not.toHaveBeenCalled();
  });

  test("should reject repair when settings/config does not exist", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue(null);

    const result = await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(result.repaired).toBe(false);
    expect(result.reason).toBe("config_missing");
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalled();
  });

  test("should reject repair when config is malformed (missing school name)", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "", type: "Private", curriculumId: "" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1 },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z" },
      academic: { levels: [], classes: [], sectionNames: [], subjects: [] },
      features: {},
    } as any);

    const result = await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(result.repaired).toBe(false);
    expect(result.reason).toBe("config_malformed");
    expect(mockTenantRepo.restoreTenant).not.toHaveBeenCalled();
  });

  test("should not manufacture an academic year during repair", async () => {
    mockTenantRepo.verifyTenantExists.mockResolvedValue(false);
    mockTenantRepo.verifyUserTenantAssociation.mockResolvedValue(true);
    mockConfigRepo.getConfiguration.mockResolvedValue({
      id: "config",
      tenantId: "tenant_123",
      state: "Published",
      school: { name: "Test School", type: "Private", curriculumId: "federal" },
      metadata: { tenantId: "tenant_123", schemaVersion: 2, configurationVersion: 1, academicYearId: null, configuredBy: "original_owner" },
      version: { number: 1, createdAt: "2026-01-01T00:00:00Z", createdBy: "original_owner" },
      academic: { levels: [], classes: [], sectionNames: ["A"], subjects: [] },
      features: {},
    } as any);

    await service.provisionOrRepairTenant("tenant_123", "user_abc");

    expect(mockTenantRepo.restoreTenant).toHaveBeenCalledWith(
      "tenant_123",
      expect.objectContaining({ name: "Test School", status: "active", ownerId: "original_owner" })
    );
  });
});
