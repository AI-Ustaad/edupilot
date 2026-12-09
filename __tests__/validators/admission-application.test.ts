// __tests__/validators/admission-application.test.ts
//
// Public admissions form validation (Top 10 feature #9): the form is
// minimal but strict — a submission without a reachable guardian (valid
// email + Pakistani phone) or a class applied for must fail before any
// write, because enrolment later requires the guardian email.
import {
  PublicApplicationSchema,
  StageMoveSchema,
  ApplicationNoteSchema,
} from "@/validators/admission/AdmissionApplicationValidator";

function validForm(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

describe("PublicApplicationSchema", () => {
  it("accepts a complete valid application and normalises phone/email", () => {
    const parsed = PublicApplicationSchema.safeParse(
      validForm({ guardianPhone: "0300 1234567", guardianEmail: "  Father.Shah@Gmail.com " })
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.guardianPhone).toBe("03001234567");
      expect(parsed.data.guardianEmail).toBe("Father.Shah@Gmail.com");
    }
  });

  it("accepts +92 and 92 phone spellings, normalising to 03XXXXXXXXX", () => {
    const parsed = PublicApplicationSchema.safeParse(
      validForm({ guardianPhone: "+92 300 1234567" })
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.guardianPhone).toBe("03001234567");
  });

  it("fills defaults for optional fields", () => {
    const parsed = PublicApplicationSchema.safeParse({
      studentFirstName: "Ahmed",
      guardianName: "Muhammad Shah",
      guardianPhone: "03001234567",
      guardianEmail: "father.shah@gmail.com",
      classAppliedFor: "Class 5",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.studentLastName).toBe("");
      expect(parsed.data.gender).toBe("Male");
      expect(parsed.data.guardianRelation).toBe("Guardian");
      expect(parsed.data.dateOfBirth).toBe("");
    }
  });

  it("rejects a missing student first name", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ studentFirstName: "" }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a missing guardian name", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ guardianName: " " }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a missing guardian phone", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ guardianPhone: "" }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a malformed guardian phone", () => {
    for (const phone of ["12345", "03001234", "04001234567", "0300123456"]) {
      const parsed = PublicApplicationSchema.safeParse(validForm({ guardianPhone: phone }));
      expect(parsed.success).toBe(false);
    }
  });

  it("rejects a missing guardian email", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ guardianEmail: "" }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a malformed guardian email", () => {
    for (const email of ["not-an-email", "father@", "@gmail.com", "father shah@gmail.com"]) {
      const parsed = PublicApplicationSchema.safeParse(validForm({ guardianEmail: email }));
      expect(parsed.success).toBe(false);
    }
  });

  it("rejects placeholder guardian emails (example.com / test domains)", () => {
    for (const email of ["father@example.com", "parent@test.com", "a@school.test"]) {
      const parsed = PublicApplicationSchema.safeParse(validForm({ guardianEmail: email }));
      expect(parsed.success).toBe(false);
    }
  });

  it("rejects a missing class applied for", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ classAppliedFor: "   " }));
    expect(parsed.success).toBe(false);
  });

  it("rejects a malformed date of birth but allows it empty", () => {
    expect(PublicApplicationSchema.safeParse(validForm({ dateOfBirth: "01/05/2016" })).success).toBe(false);
    expect(PublicApplicationSchema.safeParse(validForm({ dateOfBirth: "2016-05-01" })).success).toBe(true);
    expect(PublicApplicationSchema.safeParse(validForm({ dateOfBirth: "" })).success).toBe(true);
  });

  it("rejects an unknown gender", () => {
    const parsed = PublicApplicationSchema.safeParse(validForm({ gender: "Unknown" }));
    expect(parsed.success).toBe(false);
  });
});

describe("StageMoveSchema", () => {
  it("accepts every pipeline stage", () => {
    for (const stage of ["new", "contacted", "documents", "approved", "rejected", "enrolled"]) {
      expect(StageMoveSchema.safeParse({ stage }).success).toBe(true);
    }
  });

  it("rejects an unknown stage", () => {
    expect(StageMoveSchema.safeParse({ stage: "bogus" }).success).toBe(false);
    expect(StageMoveSchema.safeParse({}).success).toBe(false);
  });
});

describe("ApplicationNoteSchema", () => {
  it("accepts a note and rejects empty/blank notes", () => {
    expect(ApplicationNoteSchema.safeParse({ note: "Called the guardian." }).success).toBe(true);
    expect(ApplicationNoteSchema.safeParse({ note: "" }).success).toBe(false);
    expect(ApplicationNoteSchema.safeParse({ note: "   " }).success).toBe(false);
  });
});
