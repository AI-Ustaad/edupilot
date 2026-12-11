import { StudentService } from "@/services/StudentService";
import { StudentRepository } from "@/repositories/student.repository";
import { ValidationError } from "@/errors/AppError";
import {
  GUARDIAN_EMAIL_REQUIRED_MESSAGE,
  GUARDIAN_EMAIL_INVALID_MESSAGE,
  PLACEHOLDER_EMAIL_MESSAGE,
} from "@/lib/validation/contact";

jest.mock("@/repositories/student.repository");

/**
 * Guardian email is REQUIRED on student CREATE (feature #2 follow-up,
 * 8 Dec 2026): parent alerts can only reach a parent when an email is on
 * file. Create must reject a missing/invalid email with a 400
 * ValidationError and a clear message — and accept a valid one.
 *
 * UPDATE grandfathers existing records (10 Dec 2026 re-audit #9): an edit
 * of a record with no email on file must save without inventing one; only
 * a non-empty email supplied by the edit itself is validated.
 */
describe("StudentService guardian email required", () => {
  let studentRepo: jest.Mocked<StudentRepository>;
  let service: StudentService;
  const tenantId = "tenant_guardian_email";
  const userId = "admin_1";

  const existingWithoutEmail: any = {
    id: "stu_1",
    fullName: "Ahmed Shah",
    classGrade: "Class 1",
    section: "A",
    status: "Active",
    phone: "03001234567",
    email: "",
    guardianName: "Test Guardian",
    guardianPhone: "03001234567",
  };

  const existingWithEmail: any = {
    ...existingWithoutEmail,
    email: "old@school.com",
    guardianEmail: "old@school.com",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    studentRepo = new StudentRepository() as any;
    service = new StudentService(studentRepo);
    studentRepo.findAllRollNumbers.mockResolvedValue([]);
    studentRepo.findByRollNumber.mockResolvedValue(null);
    studentRepo.save.mockImplementation(async (doc: any) => ({
      ...doc,
      id: "stu_new",
    }));
    studentRepo.update.mockResolvedValue(undefined as any);
  });

  describe("create", () => {
    const baseCreate: any = {
      fullName: "Ahmed Shah",
      classGrade: "Class 1",
      section: "A",
    };

    it("rejects a missing guardian email with a 400 and a clear message", async () => {
      await expect(
        service.create(baseCreate, tenantId, userId)
      ).rejects.toThrow(ValidationError);
      await expect(
        service.create(baseCreate, tenantId, userId)
      ).rejects.toThrow(GUARDIAN_EMAIL_REQUIRED_MESSAGE);
      expect(studentRepo.save).not.toHaveBeenCalled();
    });

    it("rejects an invalid guardian email format", async () => {
      await expect(
        service.create(
          { ...baseCreate, guardianEmail: "not-an-email" },
          tenantId,
          userId
        )
      ).rejects.toThrow(GUARDIAN_EMAIL_INVALID_MESSAGE);
      expect(studentRepo.save).not.toHaveBeenCalled();
    });

    it("rejects a placeholder guardian email", async () => {
      await expect(
        service.create(
          { ...baseCreate, guardianEmail: "parent@example.com" },
          tenantId,
          userId
        )
      ).rejects.toThrow(PLACEHOLDER_EMAIL_MESSAGE);
      expect(studentRepo.save).not.toHaveBeenCalled();
    });

    it("accepts a valid guardian email and stores it flat", async () => {
      const created = await service.create(
        { ...baseCreate, guardianEmail: "  parent@school.com  " },
        tenantId,
        userId
      );
      expect(studentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ guardianEmail: "parent@school.com" }),
        tenantId
      );
      expect(created.guardianEmail).toBe("parent@school.com");
    });

    it("accepts the email field (Add form sends `email`, not `guardianEmail`)", async () => {
      const created = await service.create(
        { ...baseCreate, email: "parent@school.com" },
        tenantId,
        userId
      );
      expect(studentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ guardianEmail: "parent@school.com" }),
        tenantId
      );
      expect(created.guardianEmail).toBe("parent@school.com");
    });
  });

  describe("update", () => {
    // Grandfather rule (10 Dec 2026 re-audit #9): the email requirement
    // applies to NEW students only. An edit of an existing record with
    // no email anywhere must save — Ahmed Shah's real record has no
    // guardian email and the old rule blocked every edit of it unless
    // the admin invented an address.
    it("allows saving a student that has no email anywhere (grandfathered)", async () => {
      studentRepo.findById.mockResolvedValue(existingWithoutEmail);
      const updated = await service.update(
        tenantId,
        "stu_1",
        { fullName: "Ahmed Shah" },
        userId
      );
      expect(updated).not.toBeNull();
      expect(studentRepo.update).toHaveBeenCalledWith(
        "stu_1",
        expect.objectContaining({ guardianEmail: "", email: "" }),
        tenantId
      );
    });

    it("rejects an invalid guardian email on update", async () => {
      studentRepo.findById.mockResolvedValue(existingWithoutEmail);
      await expect(
        service.update(
          tenantId,
          "stu_1",
          { guardianEmail: "not-an-email" },
          userId
        )
      ).rejects.toThrow(GUARDIAN_EMAIL_INVALID_MESSAGE);
      expect(studentRepo.update).not.toHaveBeenCalled();
    });

    it("accepts a valid guardian email on update and persists it flat", async () => {
      studentRepo.findById.mockResolvedValue(existingWithoutEmail);
      const updated = await service.update(
        tenantId,
        "stu_1",
        { guardianEmail: "  new@school.com  " },
        userId
      );
      expect(updated).not.toBeNull();
      expect(studentRepo.update).toHaveBeenCalledWith(
        "stu_1",
        expect.objectContaining({
          guardianEmail: "new@school.com",
          email: "new@school.com",
        }),
        tenantId
      );
    });

    it("lets an unrelated edit through when the record already has an email", async () => {
      studentRepo.findById.mockResolvedValue(existingWithEmail);
      const updated = await service.update(
        tenantId,
        "stu_1",
        { fullName: "Ahmed Shah" },
        userId
      );
      expect(updated).not.toBeNull();
      expect(studentRepo.update).toHaveBeenCalledWith(
        "stu_1",
        expect.objectContaining({ guardianEmail: "old@school.com" }),
        tenantId
      );
    });

    it("rejects a placeholder guardian email supplied on update", async () => {
      studentRepo.findById.mockResolvedValue(existingWithoutEmail);
      await expect(
        service.update(
          tenantId,
          "stu_1",
          { guardianEmail: "parent@example.com" },
          userId
        )
      ).rejects.toThrow(PLACEHOLDER_EMAIL_MESSAGE);
      expect(studentRepo.update).not.toHaveBeenCalled();
    });

    it("keeps the stored email when the edit supplies none (nested contacts input)", async () => {
      // An edit that carries an (empty) contacts object supplies no email
      // itself, so the stored email is what is persisted.
      studentRepo.findById.mockResolvedValue(existingWithEmail);
      const updated = await service.update(
        tenantId,
        "stu_1",
        { fullName: "Ahmed Shah", contacts: {} },
        userId
      );
      expect(updated).not.toBeNull();
      expect(studentRepo.update).toHaveBeenCalledWith(
        "stu_1",
        expect.objectContaining({ guardianEmail: "old@school.com" }),
        tenantId
      );
    });
  });
});
