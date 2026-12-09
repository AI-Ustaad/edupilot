// T1: unit tests for the fabricated-seed signature matcher in
// scripts/migrations/cleanup-fabricated-marks.ts.
// Fixtures only — no Firestore, no production connection.
import {
  isFabricatedSeedDoc,
  isLegacyScienceDoc,
  rekeyedGeneralScienceId,
  parseArgs,
  type MarkDocLike,
} from "../../scripts/migrations/cleanup-fabricated-marks";

const seed = (overrides: Partial<MarkDocLike>): MarkDocLike => ({
  id: "st_103_FinalExams_Mathematics",
  studentId: "st_103",
  subject: "Mathematics",
  term: "Final Exams",
  marksObtained: 90,
  deleted: false,
  ...overrides,
});

describe("isFabricatedSeedDoc — signature matcher", () => {
  it.each([
    ["Final Exams Mathematics 90", "st_103_FinalExams_Mathematics", "Mathematics", "Final Exams", 90],
    ["Final Exams English 85", "st_103_FinalExams_English", "English", "Final Exams", 85],
    ["Final Exams General Science 88", "st_103_FinalExams_GeneralScience", "General Science", "Final Exams", 88],
    ["1st Term Pakistan Studies 65", "st_103_1stTerm_PakistanStudies", "Pakistan Studies", "1st Term", 65],
    ["1st Term English 88 (Ahmed)", "stu_1_1stTerm_English", "English", "1st Term", 88],
    ["1st Term Mathematics 92 (Ahmed)", "stu_1_1stTerm_Mathematics", "Mathematics", "1st Term", 92],
    ["1st Term English 80 (Ayaan)", "stu_2_1stTerm_English", "English", "1st Term", 80],
    ["1st Term Mathematics 85 (Ayaan)", "stu_2_1stTerm_Mathematics", "Mathematics", "1st Term", 85],
  ])("matches seeded doc: %s", (_label, id, subject, term, value) => {
    expect(isFabricatedSeedDoc(seed({ id, subject, term, marksObtained: value }))).toBe(true);
  });

  it("does NOT match a real saveMark() entry with the same id and value (has createdBy/updatedBy)", () => {
    expect(
      isFabricatedSeedDoc(
        seed({ createdBy: "teacher-1", updatedBy: "teacher-1" }),
      ),
    ).toBe(false);
  });

  it("does NOT match when only createdBy is present", () => {
    expect(isFabricatedSeedDoc(seed({ createdBy: "teacher-1" }))).toBe(false);
  });

  it("does NOT match a matching id with a non-seeded value", () => {
    expect(isFabricatedSeedDoc(seed({ marksObtained: 72 }))).toBe(false);
    expect(isFabricatedSeedDoc(seed({ id: "st_103_1stTerm_PakistanStudies", subject: "Pakistan Studies", term: "1st Term", marksObtained: 70 }))).toBe(false);
  });

  it("does NOT match a doc whose id does not follow the seed pattern", () => {
    expect(isFabricatedSeedDoc(seed({ id: "random-doc-1" }))).toBe(false);
    expect(isFabricatedSeedDoc(seed({ id: "st_103_FinalExams_Urdu", subject: "Urdu", marksObtained: 90 }))).toBe(false);
  });

  it("does NOT match an already soft-deleted doc", () => {
    expect(isFabricatedSeedDoc(seed({ deleted: true }))).toBe(false);
  });

  it("does NOT treat updatedAt alone as real-entry metadata (repo stamps it on seeds too)", () => {
    expect(isFabricatedSeedDoc(seed({ updatedAt: "2026-12-01T00:00:00.000Z" }))).toBe(true);
  });

  it("does NOT match a legacy Science doc (handled by --rekey-science instead)", () => {
    const legacy = seed({
      id: "st_103_FinalExams_Science",
      subject: "Science",
      marksObtained: 71,
      createdBy: "teacher-1",
      updatedBy: "teacher-1",
    });
    expect(isFabricatedSeedDoc(legacy)).toBe(false);
    expect(isLegacyScienceDoc(legacy)).toBe(true);
  });
});

describe("isLegacyScienceDoc / rekeyedGeneralScienceId", () => {
  it("matches subject 'Science' (any case/whitespace), not already-deleted docs", () => {
    expect(isLegacyScienceDoc(seed({ subject: "Science" }))).toBe(true);
    expect(isLegacyScienceDoc(seed({ subject: " science " }))).toBe(true);
    expect(isLegacyScienceDoc(seed({ subject: "General Science" }))).toBe(false);
    expect(isLegacyScienceDoc(seed({ subject: "Science", deleted: true }))).toBe(false);
  });

  it("builds the canonical General Science doc id from the stored term", () => {
    expect(rekeyedGeneralScienceId(seed({ studentId: "st_103", term: "Final Exams" }))).toBe(
      "st_103_FinalExams_GeneralScience",
    );
    expect(rekeyedGeneralScienceId(seed({ studentId: "stu_1", term: "1st Term" }))).toBe(
      "stu_1_1stTerm_GeneralScience",
    );
  });
});

describe("parseArgs", () => {
  it("requires --tenant", () => {
    expect(() => parseArgs([])).toThrow("--tenant <id> is required");
  });

  it("defaults to dry run", () => {
    const args = parseArgs(["--tenant", "t1"]);
    expect(args.apply).toBe(false);
    expect(args.tenant).toBe("t1");
  });

  it("requires --i-have-owner-approval with --apply", () => {
    expect(() => parseArgs(["--tenant", "t1", "--apply"])).toThrow("--i-have-owner-approval");
    expect(parseArgs(["--tenant", "t1", "--apply", "--i-have-owner-approval"]).apply).toBe(true);
  });

  it("parses --out and --rekey-science", () => {
    const args = parseArgs(["--tenant", "t1", "--rekey-science", "--out", "r.json"]);
    expect(args.rekeyScience).toBe(true);
    expect(args.out).toBe("r.json");
  });
});
