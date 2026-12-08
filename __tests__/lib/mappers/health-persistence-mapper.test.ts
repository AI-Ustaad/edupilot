// HealthPersistenceMapper (Top 10 feature #4): DTO <-> Firestore <-> entity.
import { HealthPersistenceMapper } from "@/lib/mappers/HealthPersistenceMapper";

describe("HealthPersistenceMapper", () => {
  test("fromDTO cleans lists: trims, de-duplicates, drops empties", () => {
    const entity = HealthPersistenceMapper.fromDTO(
      {
        bloodGroup: " o+ ",
        allergies: [" Peanuts ", "peanuts", "", "Dust"],
        chronicConditions: ["Asthma"],
        vaccinations: [{ name: " Polio ", date: "2024-01-15", dose: "1st" }, { name: " " }],
        emergencyContacts: [
          { name: "Father", relation: "Father", phone: "0300-1" },
          { name: "", phone: "" },
        ],
        medicalNotes: "  Carries inhaler  ",
        doctor: { name: "Dr. Ayesha", phone: "0300-9" },
      },
      "s-1",
      "t-1"
    );
    expect(entity.blood?.bloodGroup).toBe("o+");
    expect(entity.conditions?.allergies).toEqual(["Peanuts", "Dust"]);
    expect(entity.conditions?.chronicConditions).toEqual(["Asthma"]);
    expect(entity.immunisation?.vaccinations).toEqual([
      { name: "Polio", date: "2024-01-15", dose: "1st" },
    ]);
    expect(entity.emergency?.contacts).toEqual([
      { name: "Father", relation: "Father", phone: "0300-1" },
    ]);
    expect(entity.care?.medicalNotes).toBe("Carries inhaler");
    expect(entity.care?.doctor?.name).toBe("Dr. Ayesha");
  });

  test("toFirestore omits undefined optionals (Firestore rejects undefined)", () => {
    const doc = HealthPersistenceMapper.toFirestore(
      HealthPersistenceMapper.fromDTO({ allergies: [] }, "s-1", "t-1"),
      "admin-1"
    );
    expect(doc.studentId).toBe("s-1");
    expect(doc.tenantId).toBe("t-1");
    expect(doc.allergies).toEqual([]);
    expect("bloodGroup" in doc).toBe(false);
    expect("medicalNotes" in doc).toBe(false);
    expect("doctor" in doc).toBe(false);
    expect(doc.updatedBy).toBe("admin-1");
  });

  test("fromFirestore -> toRecord round-trips the full record", () => {
    const doc: any = {
      id: "s-1",
      studentId: "s-1",
      tenantId: "t-1",
      bloodGroup: "AB-",
      allergies: ["Peanuts"],
      chronicConditions: ["Asthma"],
      vaccinations: [{ name: "Polio", date: "2024-01-15" }],
      emergencyContacts: [{ name: "Mother", relation: "Mother", phone: "0300-2" }],
      medicalNotes: "Note",
      doctor: { name: "Dr. X" },
      updatedBy: "admin-1",
    };
    const record = HealthPersistenceMapper.toRecord(HealthPersistenceMapper.fromFirestore(doc));
    expect(record.id).toBe("s-1");
    expect(record.bloodGroup).toBe("AB-");
    expect(record.allergies).toEqual(["Peanuts"]);
    expect(record.vaccinations).toEqual([{ name: "Polio", date: "2024-01-15" }]);
    expect(record.emergencyContacts).toEqual([{ name: "Mother", relation: "Mother", phone: "0300-2" }]);
    expect(record.medicalNotes).toBe("Note");
    expect(record.doctor?.name).toBe("Dr. X");
  });

  test("fromFirestore defaults missing arrays to empty", () => {
    const record = HealthPersistenceMapper.toRecord(
      HealthPersistenceMapper.fromFirestore({ studentId: "s-9", tenantId: "t-1" } as any)
    );
    expect(record.allergies).toEqual([]);
    expect(record.chronicConditions).toEqual([]);
    expect(record.vaccinations).toEqual([]);
    expect(record.emergencyContacts).toEqual([]);
  });
});
