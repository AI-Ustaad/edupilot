/**
 * Audit 30 Dec 2026 — 7 FAILs regression tests.
 * 1 Results/GPA/report/transcript marks not showing for custom class/section
 * 2 Syllabus material created not listed
 * 3 Promote 0 eligible for test-class student
 * 4 Subject delete toast but remains
 * 5 Report Builder delete remains
 * 6 Section name shows "Section N" not full name
 * 7 Stale totals after mutation + spaces stripped in name inputs
 */
import * as fs from "fs";
import * as path from "path";
import {
  cleanSectionName,
  sectionsMatch,
  looseNameKey,
} from "@/lib/utils/formatClassLabel";
import { resolveSectionNames } from "@/lib/utils/sections";
import { createSuccessResponse } from "@/lib/api/response";
import { ConfigurationCacheService } from "@/services/configuration-cache.service";
import { mapAcademic } from "@/lib/mappers/academic.mapper";
import { MarksService } from "@/services/marks.service";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("FAIL 6: full section names preserved", () => {
  it("cleanSectionName no longer reduces to last letter", () => {
    expect(cleanSectionName("Green")).toBe("Green");
    expect(cleanSectionName("TEST-AUDIT30Section")).toBe("TEST-AUDIT30Section");
    expect(cleanSectionName("Section A")).toBe("A");
    expect(cleanSectionName(null)).toBe("A");
  });
  it("sectionsMatch handles exact, loose and legacy-letter forms", () => {
    expect(sectionsMatch("Green", "Green")).toBe(true);
    expect(sectionsMatch("TEST-AUDIT30 Section", "TEST-AUDIT30Section")).toBe(true);
    expect(sectionsMatch("N", "TEST-AUDIT30Section")).toBe(true); // legacy cleaned
    expect(sectionsMatch("Blue", "Red")).toBe(false);
    expect(sectionsMatch("", "A")).toBe(false);
  });
  it("looseNameKey ignores spaces/punctuation/case", () => {
    expect(looseNameKey("TEST-AUDIT30 Class")).toBe(looseNameKey("test-audit30class"));
  });
});

describe("FAIL 3: promote sections include custom class section", () => {
  it("resolveSectionNames unions class rows with tenant config", () => {
    const r = resolveSectionNames({
      classRows: [{ classGrade: "Class TEST-AUDIT30Class", sectionName: "TEST-AUDIT30Section" }],
      configSectionNames: ["A", "B", "C"],
      classGrade: "Class TEST-AUDIT30Class",
    });
    expect(r.sections).toContain("TEST-AUDIT30Section");
    expect(r.sections).toContain("A");
  });
});

describe("FAIL 1: aggregated results for custom class/section", () => {
  it("90/100 mark in custom section aggregates with GPA-ready row", async () => {
    const mark = {
      id: "m1", studentId: "st1", studentName: "Test Student", rollNumber: 45,
      classGrade: "TEST-AUDIT30Class", section: "TEST-AUDIT30Section",
      term: "Final Exams", subject: "English", marksObtained: 90, totalMarks: 100,
      percentage: 90, grade: "A+", deleted: false,
    };
    const repo: any = {
      findWithFilters: jest.fn(async (_t: string, f: any) => {
        // emulate repository filtering with sectionsMatch semantics
        return [mark].filter(
          (m) => (!f?.section || sectionsMatch(m.section, f.section)) &&
                 (!f?.term || m.term === f.term)
        );
      }),
    };
    const studentRepo: any = {
      findById: jest.fn(async () => ({ id: "st1", fullName: "Test Student", rollNumber: 45, classGrade: "TEST-AUDIT30Class", section: "TEST-AUDIT30Section" })),
      batchFindByIds: jest.fn(async () => [{ id: "st1", fullName: "Test Student", rollNumber: 45 }]),
    };
    const svc = new MarksService(repo, studentRepo);
    const rows = await svc.getAggregatedResults("t1", "Class TEST-AUDIT30Class", "TEST-AUDIT30Section", "Final Exams");
    expect(rows).toHaveLength(1);
    expect(rows[0].totalObtained).toBe(90);
    expect(rows[0].percentage).toBe("90.00");
    // service must pass the FULL section to the repository, not "N"
    expect(repo.findWithFilters.mock.calls[0][1].section).toBe("TEST-AUDIT30Section");
  });
});

describe("FAIL 2: syllabus list has no composite-index dependency", () => {
  it("repository does not orderBy createdAt and loose-matches class/subject", () => {
    const src = read("repositories/syllabus.repository.ts");
    expect(src).not.toContain('.orderBy("createdAt"');
    expect(src).toContain("looseNameKey");
  });
});

describe("FAIL 4/5/7: stale reads eliminated", () => {
  it("service worker never caches /api/* and purges legacy apis cache", () => {
    const src = read("app/sw.ts");
    expect(src).toContain("NetworkOnly");
    expect(src).toContain('url.pathname.startsWith("/api/")');
    expect(src).toContain('caches.delete("apis")');
  });
  it("API responses are no-store", () => {
    const res = createSuccessResponse({ ok: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
  it("configuration cache never serves per-instance stale config", async () => {
    const cache = new ConfigurationCacheService();
    await cache.setConfiguration("t1", { subjects: ["X"] });
    expect(await cache.getConfiguration("t1")).toBeNull();
  });
  it("every mutation invalidates active queries (totals refresh)", () => {
    const src = read("app/ClientWrapper.tsx");
    expect(src).toContain("MutationCache");
    expect(src).toContain("invalidateQueries()");
  });
  it("subject list dedupes space/case twins on read", () => {
    const out = mapAcademic({
      academic: {
        classes: [], sectionNames: ["A"],
        subjects: ["TEST-AUDIT30 Subject", "TEST-AUDIT30Subject", "English"],
      },
    } as any);
    expect(out.subjects).toEqual(["TEST-AUDIT30 Subject", "English"]);
    expect(out.subjectCount).toBe(2);
  });
  it("report delete is optimistic and toasts after refetch", () => {
    const src = read("app/(protected)/admin/reports/page.tsx");
    expect(src).toContain("onMutate");
    expect(src.indexOf("await invalidateAll()")).toBeLessThan(
      src.indexOf('showToast("Report definition deleted.')
    );
  });
  it("subject delete removes chip optimistically incl. twins", () => {
    const src = read("app/(protected)/settings/curriculum/page.tsx");
    expect(src).toContain("remaining");
    expect(src).toContain("setQueryData");
  });
});

describe("FAIL 7: spaces preserved in name inputs", () => {
  it("comma-list inputs keep raw string while typing, parse on submit", () => {
    const staff = read("app/(protected)/staff/[id]/edit/page.tsx");
    expect(staff).not.toContain('handleChange("academic", "subjects", e.target.value.split');
    expect(staff).toContain("parseList(form.academic?.subjects)");
    const quiz = read("app/(protected)/teacher/quizzes/page.tsx");
    expect(quiz).toContain("arr[qIndex].correct = e.target.value;");
  });
});
