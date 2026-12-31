/**
 * Audit 31 Dec 2026 FAILs:
 * 1 Student360 Marks 0/0 despite Exams 88 (skills placeholder wins)
 * 2 Skills save toast, history empty
 * 3 Behaviour points toast, history empty
 * + Invite User default password exposed
 * + Section full name in Students Directory / Promote table / Add Student dropdown
 */
import * as fs from "fs";
import * as path from "path";
import { select360TermMarks, dedupeMarksBySubjectAndTerm, isPlaceholderMark } from "@/lib/aggregations/shared-metrics";
import { resolveSectionDisplayName, resolveSectionNames } from "@/lib/utils/sections";
import { MarksService } from "@/services/marks.service";
import { BehaviorService } from "@/services/behavior.service";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("FAIL 1: Student360 marks — real 88 beats newer 0/0 placeholder", () => {
  const real = { subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, updatedAt: "2026-12-30T10:00:00Z" };
  const placeholder = { subject: "English", term: "Final Exams", marksObtained: 0, totalMarks: 0, skills: { "TEST skill": 5 }, updatedAt: "2026-12-31T10:00:00Z" };
  it("select360TermMarks returns 88/100, never 0/0", () => {
    const out = select360TermMarks([real, placeholder] as any);
    expect(out).toHaveLength(1);
    expect(out[0].marksObtained).toBe(88);
    expect(out[0].totalMarks).toBe(100);
  });
  it("placeholder-only subject does not render as 0/0 beside real marks", () => {
    const mathPlaceholder = { subject: "Mathematics", term: "Final Exams", marksObtained: 0, totalMarks: 0, updatedAt: "2026-12-31T10:00:00Z" };
    const out = select360TermMarks([real, mathPlaceholder] as any);
    expect(out.map((m: any) => m.subject)).toEqual(["English"]);
  });
  it("dedupe winner is the real mark regardless of recency", () => {
    const out = dedupeMarksBySubjectAndTerm([placeholder, real] as any);
    expect(out[0].marksObtained).toBe(88);
    expect(isPlaceholderMark(placeholder)).toBe(true);
    expect(isPlaceholderMark(real)).toBe(false);
  });
  it("marks repository does not exclude legacy docs lacking `deleted`", () => {
    const src = read("repositories/marks.repository.ts");
    expect(src).not.toContain('.where("deleted", "==", false)');
  });
});

describe("FAIL 2: Skills save returns merged skills for history", () => {
  it("saveSkills merges into real mark doc and returns skills", async () => {
    const repo: any = {
      findWithFilters: jest.fn(async () => [
        { id: "placeholder", subject: "English", term: "Final Exams", marksObtained: 0, totalMarks: 0, skills: { Old: 1 } },
        { id: "real", subject: "English", term: "Final Exams", marksObtained: 88, totalMarks: 100, skills: { Prior: 2 } },
      ]),
      replaceSkills: jest.fn(async () => {}),
      create: jest.fn(async () => "new"),
    };
    const studentRepo: any = { findById: jest.fn(async () => ({ id: "st1", fullName: "Test", classGrade: "Class 1", section: "A" })) };
    const svc = new MarksService(repo, studentRepo);
    const out = await svc.saveSkills(
      { studentId: "st1", term: "Final Exams", subject: "English", skills: { "TEST-AUDIT31 skill": 5 } },
      "t1", "u1"
    );
    expect(repo.replaceSkills).toHaveBeenCalledWith("real", { Prior: 2, "TEST-AUDIT31 skill": 5 }, "u1");
    expect(out.skills).toEqual({ Prior: 2, "TEST-AUDIT31 skill": 5 });
  });
  it("history read tolerates schoolId legacy docs; hook merges returned skills", () => {
    expect(read("repositories/marks.repository.ts")).toContain("d.schoolId === tenantId");
    const hook = read("hooks/useTeacher.ts");
    expect(hook).toContain('["skills", tenantId, variables.studentId]');
    expect(hook).toContain("mergeEntry()");
  });
});

describe("FAIL 3: Behaviour save returns log for history", () => {
  it("recordBehavior returns the created log", async () => {
    const repo: any = {
      findByIdempotencyKey: jest.fn(async () => null),
      create: jest.fn(async () => "log-1"),
    };
    const svc = new BehaviorService(repo);
    (svc as any).studentRepo = {
      findById: jest.fn(async () => ({ id: "st1", behaviorPoints: 0 })),
      update: jest.fn(async () => {}),
    };
    (svc as any).audit = { log: jest.fn(async () => {}) };
    const out = await svc.recordBehavior(
      { studentId: "st1", points: 5, reason: "TEST-AUDIT31 helped", idempotencyKey: "k1" },
      "t1", "u1"
    );
    expect(out.success).toBe(true);
    expect(out.log?.id).toBe("log-1");
    expect(out.log?.reason).toBe("TEST-AUDIT31 helped");
    expect(out.log?.points).toBe(5);
  });
  it("history sorts before limiting and tolerates schoolId; hook merges returned log", () => {
    const repo = read("repositories/behavior.repository.ts");
    expect(repo).toContain("schoolId === tenantId");
    expect(repo.indexOf("docs.sort")).toBeLessThan(repo.indexOf("docs.slice(0, limit)"));
    expect(read("hooks/useTeacher.ts")).toContain('["behaviorLogs", tenantId, variables.studentId]');
  });
});

describe("Invite User: no default password exposed or applied", () => {
  it("no known default password remains in invite flows", () => {
    for (const f of [
      "app/(protected)/admin/users/page.tsx",
      "hooks/useAdmin.ts",
      "app/(protected)/admin/parents/page.tsx",
    ]) {
      const src = read(f);
      expect(src).not.toContain("EduPilot@123");
      expect(src).not.toContain("Password123!");
    }
    const page = read("app/(protected)/admin/users/page.tsx");
    expect(page).toContain("Initial Password *");
    expect(page).toContain("password.length < 6");
  });
});

describe("Section full name: Directory / Promote / Add Student", () => {
  it("legacy letter resolves to unique full name", () => {
    expect(resolveSectionDisplayName("N", ["A", "B", "TEST-AUDIT31Section"])).toBe("TEST-AUDIT31Section");
    expect(resolveSectionDisplayName("TEST-AUDIT31Section", ["A"])).toBe("TEST-AUDIT31Section");
    expect(resolveSectionDisplayName("A", ["A", "B"])).toBe("A");
  });
  it("dropdown resolution drops truncated twin, keeps full name", () => {
    const r = resolveSectionNames({
      classRows: [{ classGrade: "Class 1", sectionName: "N" }],
      configSectionNames: ["A", "TEST-AUDIT31Section"],
      classGrade: "Class 1",
    });
    expect(r.sections).toContain("TEST-AUDIT31Section");
    expect(r.sections).not.toContain("N");
  });
  it("the three surfaces render the resolved full name", () => {
    expect(read("app/(protected)/students/page.tsx")).toContain("resolveSectionDisplayName(s.section, knownSections)");
    expect(read("app/(protected)/admin/promote/page.tsx")).toContain("resolveSectionDisplayName(s.section,");
    expect(read("app/(protected)/students/add/page.tsx")).toContain(">Section {sec}</option>");
  });
  it("student filter loose-matches section (Skills/Behavior dropdowns)", () => {
    expect(read("repositories/student.repository.ts")).toContain("sectionsMatch(s.section, filter.section)");
  });
});
