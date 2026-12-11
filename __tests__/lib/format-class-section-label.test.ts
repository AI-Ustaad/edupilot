// Class+section label consistency (Phase B polish item 5): one shared
// resolver writes "Class 1-A" everywhere on the parent side, with an honest
// "Class 1" fallback when no section is stored.
import { readFileSync } from "fs";
import { join } from "path";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

describe("formatClassSectionLabel", () => {
  it("joins class and section as Class 1-A from stored variants", () => {
    expect(formatClassSectionLabel("Class 1", "A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("1", "A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("CLASS 1", "Section A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("Grade 10", "b")).toBe("Class 10-B");
    expect(formatClassSectionLabel(1, "A")).toBe("Class 1-A");
  });

  it("does not double-append a section already carried by classGrade", () => {
    expect(formatClassSectionLabel("Class 1-A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("Class 1-A", "A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("1 - A", "A")).toBe("Class 1-A");
    expect(formatClassSectionLabel("Class 10 - Section A")).toBe("Class 10-A");
    // Explicit section wins over a stale compound suffix.
    expect(formatClassSectionLabel("Class 1-A", "B")).toBe("Class 1-B");
  });

  it("preserves custom multi-character section names", () => {
    expect(formatClassSectionLabel("Class 1", "Blue")).toBe("Class 1-Blue");
  });

  it("honest fallback: no section -> Class 1; no class -> empty", () => {
    expect(formatClassSectionLabel("Class 1")).toBe("Class 1");
    expect(formatClassSectionLabel("Class 1", "")).toBe("Class 1");
    expect(formatClassSectionLabel("Class 1", null)).toBe("Class 1");
    expect(formatClassSectionLabel("Class 1", undefined)).toBe("Class 1");
    expect(formatClassSectionLabel("")).toBe("");
    expect(formatClassSectionLabel(null, "A")).toBe("");
    expect(formatClassSectionLabel(undefined)).toBe("");
  });
});

describe("parent pages consume the shared resolver (item 5)", () => {
  const pages = [
    "dashboard",
    "results",
    "fees",
    "attendance",
    "homework",
    "assignments",
    "exams",
    "health",
    "timetable",
    "documents",
  ];

  it.each(pages)("parent/%s renders class via formatClassSectionLabel only", (page) => {
    const source = readFileSync(
      join(process.cwd(), `app/(protected)/parent/${page}/page.tsx`),
      "utf-8"
    );
    expect(source).toContain("formatClassSectionLabel(");
    // No raw classGrade rendering left (the old bare "Class 1" / "CLASS 1").
    expect(source).not.toMatch(/\{\s*[a-zA-Z]+\.student\?\.classGrade\s*(\|\||\})/);
    expect(source).not.toMatch(/Class \{[a-zA-Z]+\.classGrade/);
  });
});
