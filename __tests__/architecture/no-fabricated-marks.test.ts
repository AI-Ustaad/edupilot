// T1-followup: durable guard for the Part 5 global fabrication grep.
// No non-test source under services/, app/ or lib/ may contain hardcoded
// mark values or the fabricated students' names. The Exam Center page
// must derive its term list from the real marks API, never a hardcoded
// array of term rows.
//
// Precedent: __tests__/architecture/layering.test.ts (source-level guard).
import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();
const GUARD =
  /marksObtained: (90|85|88|92|65)|Imran Haider|Ahmed Shah|Ayaan Shah/;

function collectTsFiles(dirs: string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        walk(full);
      } else if (
        (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".test.tsx") &&
        !full.includes("__tests__")
      ) {
        out.push(full);
      }
    }
  };
  dirs.forEach(walk);
  return out;
}

describe("T1-followup: no fabricated marks or names in non-test source", () => {
  test("guard pattern is absent from services/, app/ and lib/", () => {
    const files = collectTsFiles([
      join(ROOT, "services"),
      join(ROOT, "app"),
      join(ROOT, "lib"),
    ]);
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const lines = content.split("\n");
      lines.forEach((line, idx) => {
        if (GUARD.test(line)) {
          violations.push(`${file.replace(ROOT + "/", "")}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  test("exam-center derives its term list from the real marks API, not hardcoded rows", () => {
    const page = readFileSync(
      join(ROOT, "app/(protected)/teacher/exam-center/page.tsx"),
      "utf8"
    );
    // Real data path: unfiltered GET /marks, grouped client-side.
    expect(page).toContain('apiClient.get("/marks")');
    // No hardcoded term rows or invented counts. (The page still builds a
    // "N Subjects • M Students Recorded" label, but from real grouped
    // marks data — the count template is computed, never a literal.)
    expect(page).not.toContain("activeExamTerms = [");
    expect(page).not.toContain("3 Subjects");
    expect(page).not.toContain("#103");
  });
});
