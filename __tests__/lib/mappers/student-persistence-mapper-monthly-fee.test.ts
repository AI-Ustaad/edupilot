// Student-edit Monthly Fee round-trip (6 Dec audit): changing the fee
// 5000 -> 5001 in the edit modal showed a success toast but never
// persisted — reload always showed 5000. The write path worked
// (StudentService.update sets monthlyFee on the document), but the READ
// path dropped it: StudentPersistenceMapper.fromFirestore never mapped
// monthlyFee, and neither the entity nor the document declared it, so the
// modal's form fell back to the 5000 default. These tests prove the
// round-trip: doc -> entity -> doc carries the per-student fee, and a
// document/entity without a fee never writes an `undefined` key
// (Firestore rejects undefined values).
import { StudentPersistenceMapper } from "@/lib/mappers/StudentPersistenceMapper";

describe("StudentPersistenceMapper monthlyFee round-trip", () => {
  describe("fromFirestore (read path)", () => {
    it("carries a stored monthlyFee of 5001 onto the entity", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-1",
        fullName: "Ahmed Shah",
        rollNumber: "1",
        status: "Active",
        monthlyFee: 5001,
      } as any);
      expect((entity as any).monthlyFee).toBe(5001);
    });

    it("coerces a string-stored fee to a number", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-2",
        fullName: "Ahmed Shah",
        rollNumber: "1",
        status: "Active",
        monthlyFee: "5001",
      } as any);
      expect((entity as any).monthlyFee).toBe(5001);
    });

    it("leaves monthlyFee undefined when the document has none", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-3",
        fullName: "Ahmed Shah",
        rollNumber: "1",
        status: "Active",
      } as any);
      expect((entity as any).monthlyFee).toBeUndefined();
    });
  });

  describe("toFirestore (stored value)", () => {
    it("writes a 5001 entity fee onto the document", () => {
      const doc = StudentPersistenceMapper.toFirestore({
        personal: { firstName: "Ahmed", lastName: "Shah" },
        academic: { classId: "Class 1", sectionId: "A" },
        monthlyFee: 5001,
      } as any, "user-1");
      expect((doc as any).monthlyFee).toBe(5001);
    });

    it("omits the monthlyFee key entirely when the entity has none (no undefined)", () => {
      const doc = StudentPersistenceMapper.toFirestore({
        personal: { firstName: "Ahmed", lastName: "Shah" },
        academic: { classId: "Class 1", sectionId: "A" },
      } as any, "user-1");
      expect("monthlyFee" in doc).toBe(false);
      expect((doc as any).monthlyFee).toBeUndefined();
    });
  });

  describe("round-trip", () => {
    it("doc 5001 -> entity -> doc still carries 5001", () => {
      const entity = StudentPersistenceMapper.fromFirestore({
        id: "student-4",
        fullName: "Ahmed Shah",
        rollNumber: "1",
        status: "Active",
        monthlyFee: 5001,
      } as any);
      const doc = StudentPersistenceMapper.toFirestore({
        personal: { firstName: entity.personal?.firstName, lastName: entity.personal?.lastName },
        academic: { classId: "Class 1", sectionId: "A" },
        monthlyFee: (entity as any).monthlyFee,
      } as any, "user-1");
      expect((doc as any).monthlyFee).toBe(5001);
    });
  });
});
