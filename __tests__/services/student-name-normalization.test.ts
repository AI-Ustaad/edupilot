// Student-name follow-up to B22 — the service-level write paths must not
// bypass the mapper's normalisation: create() with lowercase nested names,
// and update() with a flat fullName (which used to overwrite
// document.fullName verbatim after the mapper ran).
import { StudentService } from "@/services/StudentService";

// No live Firestore in unit tests — the service guards fee/section
// provisioning behind `db?.collection`, and adminDb is undefined here.
jest.mock("@/lib/firebase-admin", () => ({ adminDb: undefined }));
// The event bus writes to a Firestore event store; stub it out.
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

function makeRepository(overrides: Record<string, unknown> = {}) {
  return {
    findAllRollNumbers: jest.fn().mockResolvedValue([]),
    findByRollNumber: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockImplementation(async (doc: Record<string, unknown>) => ({
      ...doc,
      id: "student-new",
    })),
    findById: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as any;
}

function nestedInput(firstName: string, lastName: string) {
  return {
    // Guardian email is required on create (feature #2, 8 Dec 2026).
    guardianEmail: "guardian@school.edu.pk",
    identity: { admissionNumber: "ADM-TEST-1", rollNumber: "45" },
    personal: { firstName, lastName, gender: "Male" },
    academic: {
      campusId: "main",
      classId: "Class 1",
      sectionId: "A",
      admissionDate: "2026-11-28",
    },
    parentReferences: { primaryParentId: null },
    status: "Active",
  };
}

const existingDoc = {
  id: "student-1",
  fullName: "ahmed shah",
  rollNumber: "5",
  classGrade: "Class 1",
  section: "A",
  status: "Active",
  // Stored record already carries a guardian email, so the update
  // path does not demand a new one (feature #2).
  guardianEmail: "guardian@school.edu.pk",
  metadata: { version: 1, createdAt: "2026-11-01", updatedAt: "2026-11-01" },
};

describe("StudentService name normalisation (B22 follow-up)", () => {
  test("create stores a lowercase name title-cased", async () => {
    const repository = makeRepository();
    const service = new StudentService(repository);

    const created = await service.create(nestedInput("ahmed", "shah"), "tenant-a", "user-1");

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: "Ahmed Shah" }),
      "tenant-a"
    );
    expect(created.fullName).toBe("Ahmed Shah");
  });

  test("update with a flat lowercase fullName stores it title-cased", async () => {
    const repository = makeRepository({
      findById: jest.fn().mockResolvedValue(existingDoc),
    });
    const service = new StudentService(repository);

    await service.update("tenant-a", "student-1", { fullName: "ahmed shah" }, "user-1");

    expect(repository.update).toHaveBeenCalledWith(
      "student-1",
      expect.objectContaining({ fullName: "Ahmed Shah" }),
      "tenant-a"
    );
  });

  test("update with an already-correct flat name leaves it unchanged", async () => {
    const repository = makeRepository({
      findById: jest.fn().mockResolvedValue(existingDoc),
    });
    const service = new StudentService(repository);

    await service.update("tenant-a", "student-1", { fullName: "Ahmed Shah" }, "user-1");

    expect(repository.update).toHaveBeenCalledWith(
      "student-1",
      expect.objectContaining({ fullName: "Ahmed Shah" }),
      "tenant-a"
    );
  });
});
