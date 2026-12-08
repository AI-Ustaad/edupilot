// __tests__/services/admissions-portal.test.ts
//
// Online admissions portal + CRM (Top 10 feature #9).
// Covers the pipeline gates, enrolment, notes and the public status view:
// - an application can never jump to "enrolled" without approval
// - enrolment goes through StudentService.create and only from "approved"
// - a status lookup for an unknown ID returns null (never another
//   applicant's data) and the public view hides guardian contact details.
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { isValidStageTransition } from "@/entities/admission-application.entity";
import type { AdmissionApplicationDocument } from "@/documents/AdmissionApplicationDocument";
import type { IAdmissionApplicationRepository } from "@/interfaces/IAdmissionApplicationRepository";

jest.mock("@/lib/events", () => ({
  eventBus: {
    publish: jest.fn().mockResolvedValue(undefined),
    subscribe: jest.fn(),
  },
}));

type Stored = AdmissionApplicationDocument & { id: string };

/** In-memory stand-in for AdmissionApplicationRepository. */
class FakeApplicationRepository implements IAdmissionApplicationRepository {
  private docs = new Map<string, Stored>();
  private counter = 0;
  readonly updateCalls: Array<{ id: string; data: Partial<AdmissionApplicationDocument> }> = [];

  async create(
    data: Omit<AdmissionApplicationDocument, "id" | "createdAt" | "updatedAt">,
    tenantId: string
  ): Promise<string> {
    this.counter += 1;
    const id = `app-${this.counter}`;
    this.docs.set(id, { ...data, id, tenantId, createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z" } as Stored);
    return id;
  }

  async update(id: string, data: Partial<AdmissionApplicationDocument>, tenantId: string): Promise<void> {
    const existing = this.docs.get(id);
    if (!existing || (existing.tenantId && existing.tenantId !== tenantId)) {
      throw new Error("Document not found or unauthorized");
    }
    this.updateCalls.push({ id, data });
    this.docs.set(id, { ...existing, ...data } as Stored);
  }

  async findById(id: string, tenantId: string): Promise<Stored | null> {
    const doc = this.docs.get(id);
    if (!doc) return null;
    if (doc.tenantId && doc.tenantId !== tenantId) return null;
    return { ...doc };
  }

  async findAll(tenantId: string): Promise<Stored[]> {
    return Array.from(this.docs.values()).filter((d) => d.tenantId === tenantId);
  }

  async findByStage(tenantId: string, stage: string): Promise<Stored[]> {
    return (await this.findAll(tenantId)).filter((d) => (d as any).stage === stage);
  }

  /** Seed a document directly (tests set up pipeline states). */
  seed(doc: Stored): void {
    this.docs.set(doc.id, doc);
  }
}

const TENANT = "tenant-ghs-sahiwal";
const OTHER_TENANT = "tenant-other-school";

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    studentFirstName: "Ahmed",
    studentLastName: "Shah",
    dateOfBirth: "2016-05-01",
    gender: "Male" as const,
    guardianName: "Muhammad Shah",
    guardianRelation: "Father",
    guardianPhone: "0300 1234567",
    guardianEmail: "  father.shah@gmail.com ",
    classAppliedFor: "5",
    previousSchool: "Govt Primary School",
    address: "Sahiwal",
    ...overrides,
  };
}

function seedApplication(
  repo: FakeApplicationRepository,
  overrides: Partial<Stored> = {}
): Stored {
  const doc: Stored = {
    id: "app-seed-1",
    tenantId: TENANT,
    applicationId: "app-seed-1",
    studentFirstName: "Ahmed",
    studentLastName: "Shah",
    dateOfBirth: "2016-05-01",
    gender: "Male",
    guardianName: "Muhammad Shah",
    guardianRelation: "Father",
    guardianPhone: "03001234567",
    guardianEmail: "father.shah@gmail.com",
    classAppliedFor: "Class 5",
    previousSchool: "",
    address: "",
    source: "public-portal",
    stage: "new",
    notes: [],
    studentId: null,
    enrolledAt: null,
    submittedAt: "2026-12-08T09:00:00.000Z",
    ...overrides,
  };
  repo.seed(doc);
  return doc;
}

describe("AdmissionsPortalService — public submission", () => {
  it("creates the application in stage 'new' with normalised contact details", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const created = await service.submitApplication(TENANT, validInput());

    expect(created.stage).toBe("new");
    expect(created.applicationId).toBeTruthy();
    expect(created.guardianPhone).toBe("03001234567");
    expect(created.guardianEmail).toBe("father.shah@gmail.com");
    expect(created.classAppliedFor).toBe("Class 5");
    expect(created.notes).toEqual([]);
  });

  it("rejects a submission with an invalid guardian email", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(
      service.submitApplication(TENANT, validInput({ guardianEmail: "not-an-email" }))
    ).rejects.toThrow();
  });

  it("rejects a submission with an invalid guardian phone", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(
      service.submitApplication(TENANT, validInput({ guardianPhone: "12345" }))
    ).rejects.toThrow();
  });

  it("rejects a submission with no class applied for", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(
      service.submitApplication(TENANT, validInput({ classAppliedFor: "" }))
    ).rejects.toThrow();
  });
});

describe("AdmissionsPortalService — pipeline transitions", () => {
  it.each([
    ["new", "contacted", true],
    ["new", "documents", false],
    ["new", "approved", false],
    ["new", "enrolled", false],
    ["contacted", "documents", true],
    ["contacted", "approved", false],
    ["contacted", "enrolled", false],
    ["documents", "approved", true],
    ["documents", "enrolled", false],
    ["approved", "enrolled", true],
    ["approved", "rejected", false],
    ["rejected", "contacted", false],
    ["rejected", "new", false],
    ["enrolled", "new", false],
    ["enrolled", "approved", false],
    ["new", "new", false],
  ])("isValidStageTransition(%s -> %s) === %s", (from: any, to: any, expected: boolean) => {
    expect(isValidStageTransition(from, to)).toBe(expected);
  });

  it("moves new -> contacted and persists the stage", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo);
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const moved = await service.moveStage(TENANT, "app-seed-1", "contacted", "admin-1");
    expect(moved.stage).toBe("contacted");
    expect((await repo.findById("app-seed-1", TENANT))?.stage).toBe("contacted");
  });

  it("refuses a jump from new straight to enrolled", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo);
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    await expect(
      service.moveStage(TENANT, "app-seed-1", "enrolled", "admin-1")
    ).rejects.toThrow(/enroll action/);
  });

  it("refuses a jump from contacted straight to enrolled", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "contacted" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    await expect(
      service.moveStage(TENANT, "app-seed-1", "enrolled", "admin-1")
    ).rejects.toThrow(/enroll action/);
  });

  it("refuses a plain stage move into enrolled even from approved", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "approved" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    await expect(
      service.moveStage(TENANT, "app-seed-1", "enrolled", "admin-1")
    ).rejects.toThrow(/enroll action/);
    // The student must be created first — no write happened.
    expect(repo.updateCalls).toHaveLength(0);
  });

  it("refuses moves out of terminal stages", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "rejected" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    await expect(
      service.moveStage(TENANT, "app-seed-1", "contacted", "admin-1")
    ).rejects.toThrow(/Cannot move application/);
  });

  it("treats a same-stage move as a no-op with no write", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "contacted" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const result = await service.moveStage(TENANT, "app-seed-1", "contacted", "admin-1");
    expect(result.stage).toBe("contacted");
    expect(repo.updateCalls).toHaveLength(0);
  });

  it("throws for an unknown application id", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(
      service.moveStage(TENANT, "app-nope", "contacted", "admin-1")
    ).rejects.toThrow(/not found/);
  });

  it("allows rejection from new, contacted and documents", async () => {
    for (const stage of ["new", "contacted", "documents"] as const) {
      const repo = new FakeApplicationRepository();
      seedApplication(repo, { stage });
      const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
      const moved = await service.moveStage(TENANT, "app-seed-1", "rejected", "admin-1");
      expect(moved.stage).toBe("rejected");
    }
  });
});

describe("AdmissionsPortalService — notes", () => {
  it("appends a note tagged with the stage the application is in", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "documents" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const updated = await service.addNote(
      TENANT,
      "app-seed-1",
      "B-Form received, verified.",
      "admin-1",
      "Admin User"
    );
    expect(updated.notes).toHaveLength(1);
    expect(updated.notes[0]).toMatchObject({
      text: "B-Form received, verified.",
      stage: "documents",
      authorId: "admin-1",
      authorName: "Admin User",
    });
  });

  it("rejects an empty note", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo);
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(
      service.addNote(TENANT, "app-seed-1", "   ", "admin-1")
    ).rejects.toThrow(/must not be empty/);
  });
});

describe("AdmissionsPortalService — enrolment", () => {
  it("refuses to enrol an application that is not approved", async () => {
    for (const stage of ["new", "contacted", "documents", "rejected", "enrolled"] as const) {
      const repo = new FakeApplicationRepository();
      seedApplication(repo, { stage });
      const create = jest.fn();
      const service = new AdmissionsPortalService(repo, { create } as any);
      await expect(service.enroll(TENANT, "app-seed-1", "admin-1")).rejects.toThrow(
        /Only an approved application can be enrolled/
      );
      expect(create).not.toHaveBeenCalled();
    }
  });

  it("enrols an approved application via StudentService.create and marks it enrolled", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "approved" });
    const create = jest.fn().mockResolvedValue({ studentId: "stud-100", id: "stud-100" });
    const service = new AdmissionsPortalService(repo, { create } as any);

    const result = await service.enroll(TENANT, "app-seed-1", "admin-1");

    expect(create).toHaveBeenCalledTimes(1);
    const [payload, tenantId, userId] = create.mock.calls[0];
    expect(tenantId).toBe(TENANT);
    expect(userId).toBe("admin-1");
    expect(payload).toMatchObject({
      fullName: "Ahmed Shah",
      classGrade: "Class 5",
      guardianName: "Muhammad Shah",
      guardianPhone: "03001234567",
      guardianEmail: "father.shah@gmail.com",
      admissionStatus: "approved",
      status: "Active",
    });
    expect(result.studentId).toBe("stud-100");
    expect(result.application.stage).toBe("enrolled");
    expect(result.application.studentId).toBe("stud-100");
    expect(result.application.enrolledAt).toBeTruthy();
    expect((await repo.findById("app-seed-1", TENANT))?.stage).toBe("enrolled");
  });

  it("throws for an unknown application id on enrol", async () => {
    const repo = new FakeApplicationRepository();
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
    await expect(service.enroll(TENANT, "app-nope", "admin-1")).rejects.toThrow(/not found/);
  });
});

describe("AdmissionsPortalService — public status lookup", () => {
  it("returns the public view without guardian contact details or notes", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { stage: "contacted", notes: [{ id: "n1", text: "internal", stage: "new", authorId: "a", createdAt: "2026-12-08T09:00:00.000Z" }] });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const status = await service.getPublicStatus(TENANT, "app-seed-1");

    expect(status).toEqual({
      applicationId: "app-seed-1",
      studentName: "Ahmed Shah",
      classAppliedFor: "Class 5",
      stage: "contacted",
      submittedAt: "2026-12-08T09:00:00.000Z",
      updatedAt: expect.any(String),
    });
    expect(status as any).not.toHaveProperty("guardianPhone");
    expect(status as any).not.toHaveProperty("guardianEmail");
    expect(status as any).not.toHaveProperty("dateOfBirth");
    expect(status as any).not.toHaveProperty("notes");
    expect(status as any).not.toHaveProperty("address");
  });

  it("returns null for an unknown application ID (never another applicant)", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo);
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    expect(await service.getPublicStatus(TENANT, "app-does-not-exist")).toBeNull();
    // Even the real ID is invisible from another tenant.
    expect(await service.getPublicStatus(OTHER_TENANT, "app-seed-1")).toBeNull();
  });

  it("lists applications newest first, optionally filtered by stage", async () => {
    const repo = new FakeApplicationRepository();
    seedApplication(repo, { id: "app-old", applicationId: "app-old", submittedAt: "2026-12-01T09:00:00.000Z", stage: "new" });
    seedApplication(repo, { id: "app-new", applicationId: "app-new", submittedAt: "2026-12-08T09:00:00.000Z", stage: "contacted" });
    const service = new AdmissionsPortalService(repo, { create: jest.fn() } as any);

    const all = await service.listApplications(TENANT);
    expect(all.map((a) => a.id)).toEqual(["app-new", "app-old"]);

    const onlyNew = await service.listApplications(TENANT, "new");
    expect(onlyNew.map((a) => a.id)).toEqual(["app-old"]);
  });
});
