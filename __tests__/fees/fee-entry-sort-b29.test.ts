// B29 follow-up — Fee Entry list sort: the "Fee Entry — November 2026
// (50 Students)" list on /fees did NOT use the B29 shared ledger sort.
//
// Live verification 28 Nov 23:54 PKT confirmed the "Fee Ledger" table and
// the CSV export are correct (rolls 1–44, 46–49, 103, then the two
// roll-less rows last), but the Fee Entry list on the SAME page still put
// the roll-less "TEST — Add Student" between rolls #14 and #15.
// Root cause: the Fee Entry list renders `filteredStudents`, sorted by a
// local `sortStudentsNaturally` (class, then section, then roll) — a
// roll-less student in an early section sorts after its section's rolled
// students but before the next section's, so it lands mid-list. The fix
// routes the list through the same shared compareLedgerRecords() the
// ledger table, the CSV export and the API already use: strict roll
// number, roll-less records last.
import { readFileSync } from "fs";
import { join } from "path";
import { compareLedgerRecords } from "@/lib/students/rollNumbers";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

// The pre-fix page sorter, inlined here verbatim so the defect stays
// reproducible: class, then section, then roll; roll-less sorts last only
// within its own class+section group.
function preFixSortStudentsNaturally(a: any, b: any): number {
  const classA = parseInt(String(a.classGrade || "").replace(/\D/g, ""), 10) || 0;
  const classB = parseInt(String(b.classGrade || "").replace(/\D/g, ""), 10) || 0;
  if (classA !== classB) return classA - classB;

  const secA = (a.section || "").trim().toUpperCase();
  const secB = (b.section || "").trim().toUpperCase();
  if (secA !== secB) return secA.localeCompare(secB);

  const rollA = parseInt(String(a.rollNumber || "").replace(/\D/g, ""), 10);
  const rollB = parseInt(String(b.rollNumber || "").replace(/\D/g, ""), 10);
  const validRollA = !isNaN(rollA);
  const validRollB = !isNaN(rollB);
  if (validRollA && validRollB) return rollA - rollB;
  if (validRollA && !validRollB) return -1;
  if (!validRollA && validRollB) return 1;
  return (a.fullName || a.name || "").localeCompare(b.fullName || b.name || "");
}

// Live-shaped fixture: Class 1-A holds rolls 1–14, Class 1-B holds roll
// 15, Class 10 holds roll 103, and "TEST — Add Student" (Class 1-A) has
// no roll number.
function feeEntryFixture(): any[] {
  const students: any[] = [];
  for (let roll = 1; roll <= 14; roll++) {
    students.push({
      id: `stu_c1a_${roll}`,
      fullName: `Class 1-A Student ${roll}`,
      rollNumber: roll,
      classGrade: "Class 1",
      section: "A",
    });
  }
  students.push({
    id: "stu_c1b_15",
    fullName: "Class 1-B Student 15",
    rollNumber: 15,
    classGrade: "Class 1",
    section: "B",
  });
  students.push({
    id: "stu_c10_103",
    fullName: "Imran Haider",
    rollNumber: 103,
    classGrade: "Class 10",
    section: "A",
  });
  students.push({
    id: "stu_test_add",
    fullName: "TEST — Add Student",
    rollNumber: undefined,
    classGrade: "Class 1",
    section: "A",
  });
  return students;
}

describe("B29 follow-up — Fee Entry list sort", () => {
  it("reproduces the defect: the pre-fix sorter puts the roll-less student between rolls #14 and #15", () => {
    const sorted = [...feeEntryFixture()].sort(preFixSortStudentsNaturally);
    const names = sorted.map((s: any) => s.fullName);
    // Roll-less, Class 1-A: after its section's rolled students (#1–#14),
    // before the next section's (#15) — exactly the live defect.
    expect(names.indexOf("TEST — Add Student")).toBe(14);
    expect(names[13]).toBe("Class 1-A Student 14");
    expect(names[15]).toBe("Class 1-B Student 15");
  });

  it("sorts the Fee Entry fixture strictly by roll with the roll-less student last", () => {
    const sorted = [...feeEntryFixture()].sort(compareLedgerRecords);
    expect(sorted.map((s: any) => s.rollNumber ?? null)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 103, null,
    ]);
    expect(sorted[sorted.length - 1].fullName).toBe("TEST — Add Student");
  });

  it("the Fees page routes the Fee Entry list through compareLedgerRecords, not a local sorter", () => {
    const source = read("app/(protected)/fees/page.tsx");
    // The local class→section→roll sorter is gone entirely.
    expect(source).not.toContain("sortStudentsNaturally");
    // The Fee Entry list (filteredStudents) sorts with the shared rule.
    expect(source).toMatch(/filteredStudents[\s\S]*?\.sort\(compareLedgerRecords\)/);
    // The import the page already had for the ledger table is still there.
    expect(source).toContain('import { compareLedgerRecords } from "@/lib/students/rollNumbers"');
  });
});
