// T6 regression tests — no hardcoded school / demo-tenant logic.
//
// A tenant named "Foo Academy" must never see the word "Sahiwal" in
// analytics, settings-general, report-card, ID card, transcript or AI
// fallback output; an email containing the demo string gets no quota
// change; quota resolves strictly from plan / custom limit.
import { NextRequest } from "next/server";
import { resolveSchoolDisplay, DEFAULT_SCHOOL_DISPLAY } from "@/lib/tenant/tenant-display";
import { SettingsGeneralService } from "@/services/settings-general.service";
import { SettingsRepository } from "@/repositories/settings.repository";
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { ConfigurationCacheService } from "@/services/configuration-cache.service";
import { checkTenantAiQuota, resolveAiQuotaLimit, resetAiRateLimit } from "@/lib/ai/ai-quota-guard";
import { buildStudentReportCardDoc } from "@/lib/utils/reportCardPdf";
import { buildTranscriptPdfDoc } from "@/services/transcript.service";
import { buildTranscript } from "@/lib/utils/transcript";
import { IdCardService } from "@/services/id-card.service";
import { PLACEHOLDER_EMAIL_MESSAGE, validateContactField } from "@/lib/validation/contact";
import { getTenantContextSnapshot } from "@/lib/ai/tenant-snapshot";
import { TenantRepository } from "@/repositories/tenant.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { AcademicYearService } from "@/services/academic-year.service";
import { POST as chatbotRoute } from "@/app/api/v1/ai/chatbot/route";
import { POST as agentsRoute } from "@/app/api/v1/ai/agents/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { agentRegistry } from "@/lib/ai/agents/AgentRegistry";

jest.mock("@/lib/auth/auth-server", () => ({
  getSessionUser: jest.fn(),
}));

jest.mock("@/lib/ai/agents/AgentRegistry", () => ({
  agentRegistry: {
    listAgents: jest.fn().mockReturnValue(["principal", "teacher", "finance", "hr", "admission", "parent", "student"]),
    execute: jest.fn(),
  },
  AgentNotFoundError: class AgentNotFoundError extends Error {},
}));

jest.mock("@/repositories/settings.repository");
jest.mock("@/repositories/configuration.repository");
jest.mock("@/services/configuration-cache.service");

const mockSubscriptions: Record<string, any> = {};
const mockAiUsageDocs: any[] = [];

const mockDoc = (id: string, collectionName: string) => ({
  get: jest.fn().mockImplementation(async () => {
    if (collectionName === "subscriptions") {
      const data = mockSubscriptions[id];
      return { exists: !!data, data: () => data || null };
    }
    return { exists: false, data: () => null };
  }),
  set: jest.fn().mockResolvedValue(undefined),
  update: jest.fn().mockResolvedValue(undefined),
  collection: jest.fn().mockImplementation(() => ({
    doc: jest.fn().mockImplementation((subId: string) => mockDoc(subId, `${collectionName}/${id}`)),
    get: jest.fn().mockResolvedValue({ exists: false, empty: true, docs: [] }),
  })),
});

const mockCollection = (name: string) => ({
  doc: jest.fn().mockImplementation((id: string) => mockDoc(id, name)),
  where: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  get: jest.fn().mockImplementation(async () => {
    if (name === "ai_usage") {
      return {
        size: mockAiUsageDocs.length,
        docs: mockAiUsageDocs.map((docData, i) => ({ id: `usage_${i}`, data: () => docData })),
      };
    }
    return { size: 0, docs: [] };
  }),
  add: jest.fn().mockImplementation(async (data: any) => {
    mockAiUsageDocs.push(data);
    return { id: `usage_${mockAiUsageDocs.length}` };
  }),
});

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: { collection: (name: string) => mockCollection(name) },
  adminAuth: { verifySessionCookie: jest.fn(), verifyIdToken: jest.fn() },
  dbTimestamp: new Date(),
}));

function pdfText(buffer: Buffer): string {
  return buffer.toString("latin1");
}

const FOO_TENANT = "tenant_foo_academy";

describe("T6: resolveSchoolDisplay", () => {
  it("returns the tenant document name for Foo Academy, never Sahiwal", async () => {
    const display = await resolveSchoolDisplay(FOO_TENANT, {
      tenantRepo: { findById: jest.fn().mockResolvedValue({ id: FOO_TENANT, name: "Foo Academy", city: "Lahore", type: "Private", boardName: "Lahore Board" }) } as any,
      configRepo: { getConfiguration: jest.fn() } as any,
    });
    expect(display.name).toBe("Foo Academy");
    expect(JSON.stringify(display)).not.toMatch(/sahiwal/i);
  });

  it("falls back to the published configuration school name when the tenant doc has none", async () => {
    const display = await resolveSchoolDisplay(FOO_TENANT, {
      tenantRepo: { findById: jest.fn().mockResolvedValue({ id: FOO_TENANT, name: "" }) } as any,
      configRepo: {
        getConfiguration: jest.fn().mockResolvedValue({
          school: { name: "Foo Academy", type: "Private", boardName: "Lahore Board", country: "PK" },
        }),
      } as any,
    });
    expect(display.name).toBe("Foo Academy");
  });

  it("falls back to the neutral name when neither tenant nor configuration exists", async () => {
    const display = await resolveSchoolDisplay("tenant_unknown_xyz", {
      tenantRepo: { findById: jest.fn().mockResolvedValue(null) } as any,
      configRepo: { getConfiguration: jest.fn().mockResolvedValue(null) } as any,
    });
    expect(display).toEqual({ name: "Your School" });
    expect(DEFAULT_SCHOOL_DISPLAY.name).toBe("Your School");
  });
});

describe("T6: settings-general never invents the hardcoded school", () => {
  let settingsRepo: jest.Mocked<SettingsRepository>;
  let configRepo: jest.Mocked<ConfigurationRepository>;
  let cache: jest.Mocked<ConfigurationCacheService>;
  let service: SettingsGeneralService;

  beforeEach(() => {
    jest.clearAllMocks();
    settingsRepo = new SettingsRepository() as any;
    configRepo = new ConfigurationRepository() as any;
    cache = new ConfigurationCacheService() as any;
    service = new SettingsGeneralService(settingsRepo, configRepo, cache);
  });

  it("returns Foo Academy from the master configuration, with no Sahiwal anywhere", async () => {
    configRepo.getConfiguration.mockResolvedValue({
      school: { name: "Foo Academy", type: "Private", curriculumId: "cambridge", boardName: "Cambridge Board", country: "PK" },
      academic: { levels: ["Primary"], classes: [], sectionNames: ["A"], subjects: ["Math"], requiredLabs: [], requiredTeachers: {} },
    } as any);
    settingsRepo.getGeneral.mockResolvedValue({ city: "Lahore" });
    const result = await service.getGeneral(FOO_TENANT);
    expect(result?.schoolName).toBe("Foo Academy");
    expect(JSON.stringify(result)).not.toMatch(/sahiwal/i);
  });

  it("returns the neutral name with no invented city when nothing is configured", async () => {
    configRepo.getConfiguration.mockResolvedValue(null);
    settingsRepo.getGeneral.mockResolvedValue(null);
    const result = await service.getGeneral(FOO_TENANT);
    expect(result?.schoolName).toBe("Your School");
    expect(JSON.stringify(result)).not.toMatch(/sahiwal/i);
  });
});

describe("T6: AI quota resolves strictly from plan / custom limit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAiRateLimit();
    for (const key of Object.keys(mockSubscriptions)) delete mockSubscriptions[key];
    mockAiUsageDocs.length = 0;
  });

  it("resolveAiQuotaLimit: free plan is 50, starter is 500, custom limit wins", () => {
    expect(resolveAiQuotaLimit("free")).toBe(50);
    expect(resolveAiQuotaLimit("starter")).toBe(500);
    expect(resolveAiQuotaLimit("free", 700)).toBe(700);
    expect(resolveAiQuotaLimit("unknown-plan")).toBe(50);
  });

  it("a tenant whose id contains the demo string gets the free-plan limit, not 500", async () => {
    const check = await checkTenantAiQuota("tenant_ghs_sahiwal");
    expect(check.allowed).toBe(true);
    expect(check.limit).toBe(50);
  });

  it("a tenant literally named 'default' gets the free-plan limit, not 500", async () => {
    const check = await checkTenantAiQuota("default");
    expect(check.allowed).toBe(true);
    expect(check.limit).toBe(50);
  });

  it("an explicit custom limit on the subscription is honoured", async () => {
    mockSubscriptions["tenant_custom"] = { planId: "free", status: "active", limits: { aiMonthlyQuota: 700 } };
    const check = await checkTenantAiQuota("tenant_custom");
    expect(check.limit).toBe(700);
  });
});

describe("T6: documents never print the hardcoded school", () => {
  it("report card without a school name prints 'Your School', not Sahiwal", () => {
    const doc = buildStudentReportCardDoc({
      studentId: "stu-1",
      studentName: "Test Student",
      rollNumber: 7,
      classGrade: "Class 1",
      section: "A",
      marks: [{ subject: "English", marksObtained: 80, totalMarks: 100 }],
      totalObtained: 80,
      totalMax: 100,
      percentage: 80,
      grade: "A",
    });
    const text = pdfText(Buffer.from(doc.output("arraybuffer")));
    expect(text).toContain("Your School");
    expect(text).not.toMatch(/sahiwal/i);
    expect(text).not.toContain("Punjab Government");
    expect(text).not.toContain("Imran Haider");
  });

  it("transcript PDF without a school name prints 'Your School', not Sahiwal", () => {
    const t = buildTranscript(
      { studentId: "stu-1", fullName: "Test Student", classGrade: "Class 1", section: "A", rollNumber: 7 },
      []
    );
    const doc = buildTranscriptPdfDoc(t);
    const text = pdfText(Buffer.from(doc.output("arraybuffer")));
    expect(text).toContain("Your School");
    expect(text).not.toMatch(/sahiwal/i);
  });

  it("ID card without a school name prints 'Your School', not Sahiwal", async () => {
    const mockRepo: any = {
      findById: jest.fn().mockResolvedValue({ id: "stu-1", fullName: "Test Student", fatherName: "Father", classGrade: "Class 1", section: "A", rollNumber: 7 }),
      findBySection: jest.fn().mockResolvedValue([]),
    };
    const service = new IdCardService(mockRepo);
    const buf = await service.generateIdCard(FOO_TENANT, "stu-1");
    const text = pdfText(buf);
    expect(text).toContain("Your School");
    expect(text).not.toMatch(/sahiwal/i);
  });
});

describe("T6: contact validation message is generic", () => {
  it("placeholder-email message suggests no specific school domain", () => {
    expect(PLACEHOLDER_EMAIL_MESSAGE).not.toMatch(/sahiwal|ghssahiwal/i);
    expect(validateContactField("email", "x@example.com").error).toBe(PLACEHOLDER_EMAIL_MESSAGE);
  });
});

describe("T6: AI tenant snapshot for Foo Academy", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("snapshot names Foo Academy from the tenant doc and never says Sahiwal", async () => {
    jest.spyOn(TenantRepository.prototype, "findById").mockResolvedValue({ id: FOO_TENANT, name: "Foo Academy" } as any);
    jest.spyOn(StudentRepository.prototype, "findAll").mockResolvedValue([{ classGrade: "Class 1", section: "A" }] as any);
    jest.spyOn(StaffRepository.prototype, "findAll").mockResolvedValue([] as any);
    jest.spyOn(FeesRepository.prototype, "findAll").mockResolvedValue([] as any);
    jest.spyOn(AcademicYearService.prototype, "getCurrentAcademicYear").mockResolvedValue({ id: "ay-1", name: "2026-2027", startDate: "", endDate: "", source: "derived" } as any);
    const snapshot = await getTenantContextSnapshot(FOO_TENANT);
    expect(snapshot).toContain("Foo Academy");
    expect(snapshot).not.toMatch(/sahiwal/i);
  });

  it("snapshot failure fallback is generic and never invents a school", async () => {
    jest.spyOn(TenantRepository.prototype, "findById").mockRejectedValue(new Error("db down"));
    jest.spyOn(StudentRepository.prototype, "findAll").mockRejectedValue(new Error("db down"));
    jest.spyOn(StaffRepository.prototype, "findAll").mockRejectedValue(new Error("db down"));
    jest.spyOn(FeesRepository.prototype, "findAll").mockRejectedValue(new Error("db down"));
    jest.spyOn(AcademicYearService.prototype, "getCurrentAcademicYear").mockRejectedValue(new Error("db down"));
    const snapshot = await getTenantContextSnapshot(FOO_TENANT);
    expect(snapshot).not.toMatch(/sahiwal/i);
    expect(snapshot).toMatch(/unavailable|Your School/i);
  });
});

describe("T6: AI fallback answers for Foo Academy", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    resetAiRateLimit();
    for (const key of Object.keys(mockSubscriptions)) delete mockSubscriptions[key];
    mockAiUsageDocs.length = 0;
    (agentRegistry.execute as jest.Mock).mockRejectedValue(new Error("provider down"));
    jest.spyOn(TenantRepository.prototype, "findById").mockResolvedValue({ id: FOO_TENANT, name: "Foo Academy" } as any);
  });

  it("chatbot fallback names Foo Academy, never Sahiwal", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", email: "teacher@fooacademy.edu", role: "teacher", tenantId: FOO_TENANT });
    const req = new NextRequest("http://localhost/api/v1/ai/chatbot", {
      method: "POST",
      body: JSON.stringify({ question: "How many students are enrolled?" }),
    });
    const res = await chatbotRoute(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data.answer).toContain("Foo Academy");
    expect(data.data.answer).not.toMatch(/sahiwal/i);
  });

  it("agents fallback names Foo Academy, never Sahiwal", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({ uid: "u1", email: "principal@fooacademy.edu", role: "admin", tenantId: FOO_TENANT });
    const req = new NextRequest("http://localhost/api/v1/ai/agents", {
      method: "POST",
      body: JSON.stringify({ agentType: "principal", query: "Give me an executive summary" }),
    });
    const res = await agentsRoute(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data.answer).toContain("Foo Academy");
    expect(data.data.answer).not.toMatch(/sahiwal/i);
  });
});
