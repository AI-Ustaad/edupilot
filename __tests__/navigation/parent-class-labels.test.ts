// Batch 4 item 4: class-label residuals from live parent verification
// of PR #118. (a) /parent/fees and /parent/attendance showed no class
// label for a single-child parent (label only existed in the
// multi-child selector). (b) Child profile + parent profile showed
// "CLASS 1 - SECTION A" instead of "Class 1-A". (c) Top-nav Profile
// sat flush against the right viewport edge.
// Source-level assertions (repo convention for client pages with
// hooks; resolver behaviour itself is covered by
// __tests__/lib/format-class-section-label.test.ts).
import * as fs from "fs";
import * as path from "path";

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

describe("parent class labels (batch 4 item 4)", () => {
  it.each([
    "app/(protected)/parent/fees/page.tsx",
    "app/(protected)/parent/attendance/page.tsx",
  ])("%s shows the selected child's Class-section label under the heading", (rel) => {
    const src = read(rel);
    // Selected-child line rendered whenever children exist (not only
    // in the >1 selector), via the shared resolver.
    expect(src).toContain("children.length > 0 && (() => {");
    expect(src).toContain(
      "formatClassSectionLabel(selected?.student?.classGrade, selected?.student?.section)"
    );
  });

  it.each([
    "app/(protected)/parent/child/[id]/page.tsx",
    "app/(protected)/parent/profile/page.tsx",
  ])("%s routes the class label through the resolver, no uppercase Section format", (rel) => {
    const src = read(rel);
    expect(src).toContain(
      'formatClassSectionLabel(child.classGrade, child.section) || "Class —"'
    );
    expect(src).not.toContain("- Section ${child.section}");
    expect(src).not.toMatch(/font-bold uppercase">\s*\{child\.classGrade/);
  });

  it("no parent page renders classGrade outside the shared resolver", () => {
    const parentDir = path.join(process.cwd(), "app/(protected)/parent");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === "page.tsx") {
          const src = fs.readFileSync(full, "utf8");
          for (const line of src.split("\n")) {
            if (line.includes("classGrade") && !line.includes("formatClassSectionLabel")) {
              offenders.push(`${path.relative(process.cwd(), full)}: ${line.trim()}`);
            }
          }
        }
      }
    };
    walk(parentDir);
    expect(offenders).toEqual([]);
  });

  it("parent top nav wraps with right padding so Profile is not flush/clipped", () => {
    const src = read("app/(protected)/parent/layout.tsx");
    expect(src).toContain("flex flex-wrap gap-x-4 gap-y-2 justify-between");
    expect(src).toContain("flex-wrap justify-end items-center gap-1 pr-2");
  });
});
