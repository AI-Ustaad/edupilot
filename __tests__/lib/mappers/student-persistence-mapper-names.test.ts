// Student-name follow-up to B22 — student names must be stored and
// displayed title-cased, exactly as the staff mapper does ("ghzandar Ali"
// -> "Ghzandar Ali"). The student mapper builds fullName from
// first/last with no normalisation, so a lowercase admission propagated
// verbatim to the student list, dropdowns, fees and report cards.
import { StudentPersistenceMapper } from "@/lib/mappers/StudentPersistenceMapper";

describe("StudentPersistenceMapper name normalisation (B22 follow-up)", () => {
  describe("fromDTO (write path)", () => {
    it("stores a lowercase first/last name title-cased", () => {
      const entity = StudentPersistenceMapper.fromDTO({
        personal: { firstName: "ahmed", lastName: "shah" },
      } as any);
      expect(entity.personal?.firstName).toBe("Ahmed");
      expect(entity.personal?.lastName).toBe("Shah");
    });

    it("stores an all-caps name title-cased", () => {
      const entity = StudentPersistenceMapper.fromDTO({
        personal: { firstName: "AHMED", lastName: "SHAH" },
      } as any);
      expect(entity.personal?.firstName).toBe("Ahmed");
      expect(entity.personal?.lastName).toBe("Shah");
    });

    it("leaves an already-correct name unchanged", () => {
      const entity = StudentPersistenceMapper.fromDTO({
        personal: { firstName: "Ahmed", lastName: "Shah" },
      } as any);
      expect(entity.personal?.firstName).toBe("Ahmed");
      expect(entity.personal?.lastName).toBe("Shah");
    });

    it("leaves intentionally mixed-case names untouched", () => {
      const entity = StudentPersistenceMapper.fromDTO({
        personal: { firstName: "McDonald", lastName: "O'Brien" },
      } as any);
      expect(entity.personal?.firstName).toBe("McDonald");
      expect(entity.personal?.lastName).toBe("O'Brien");
    });
  });

  describe("toFirestore (stored value)", () => {
    it("derives the stored fullName title-cased", () => {
      const doc = StudentPersistenceMapper.toFirestore({
        personal: { firstName: "ahmed", lastName: "shah" },
        academic: { classId: "Class 1", sectionId: "A" },
      } as any, "user-1");
      expect(doc.fullName).toBe("Ahmed Shah");
    });

    it("stores a single lowercase first name title-cased", () => {
      const doc = StudentPersistenceMapper.toFirestore({
        personal: { firstName: "ahmed" },
        academic: { classId: "Class 1", sectionId: "A" },
      } as any, "user-1");
      expect(doc.fullName).toBe("Ahmed");
    });
  });

  describe("fromFirestore (read path — legacy stored value)", () => {
    it("displays the legacy stored 'ahmed shah' as 'Ahmed Shah'", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-1",
        fullName: "ahmed shah",
        rollNumber: "5",
        status: "Active",
      } as any);
      expect(entity.fullName).toBe("Ahmed Shah");
      expect(entity.personal?.firstName).toBe("Ahmed");
      expect(entity.personal?.lastName).toBe("Shah");
    });

    it("displays an all-caps stored name title-cased", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-2",
        fullName: "IQRA QURESHI",
        rollNumber: "6",
        status: "Active",
      } as any);
      expect(entity.fullName).toBe("Iqra Qureshi");
    });

    it("leaves an already-correct stored name unchanged", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-3",
        fullName: "Ahmed Shah",
        rollNumber: "7",
        status: "Active",
      } as any);
      expect(entity.fullName).toBe("Ahmed Shah");
    });
  });
});
