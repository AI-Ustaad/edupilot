// Round 3 (29 Dec 2026): student CREATE with monthlyFee 0 read back as
// Rs 5,000. Root cause: CreateStudentSchema had no monthlyFee field, so
// Zod stripped it; mapper then omitted it and reads defaulted to 5000.
import { CreateStudentSchema } from "@/dto/CreateStudentDTO";
import { StudentPersistenceMapper } from "@/lib/mappers/StudentPersistenceMapper";

const base = {
  identity: { admissionNumber: "ADM-1", rollNumber: "99" },
  personal: { firstName: "Test", lastName: "Audit29", gender: "Male" as const },
  academic: { campusId: "main", classId: "Class 1", sectionId: "A", admissionDate: "2026-12-29" },
  parentReferences: { primaryParentId: null },
  contacts: { email: "test@example.com" },
  status: "Active",
};

describe("student create monthlyFee", () => {
  it("schema preserves explicit 0", () => {
    const parsed = CreateStudentSchema.parse({ ...base, monthlyFee: 0 });
    expect(parsed.monthlyFee).toBe(0);
  });

  it("schema preserves a positive fee and omits when absent", () => {
    expect(CreateStudentSchema.parse({ ...base, monthlyFee: 7500 }).monthlyFee).toBe(7500);
    expect(CreateStudentSchema.parse(base).monthlyFee).toBeUndefined();
  });

  it("mapper DTO -> Firestore document carries explicit 0", () => {
    const parsed = CreateStudentSchema.parse({ ...base, monthlyFee: 0 });
    const entity = StudentPersistenceMapper.fromDTO(parsed);
    expect((entity as any).monthlyFee).toBe(0);
    const doc: any = StudentPersistenceMapper.toFirestore(entity, "admin_001");
    expect(doc.monthlyFee).toBe(0);
  });
});
