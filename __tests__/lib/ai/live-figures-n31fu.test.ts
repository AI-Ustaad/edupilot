import * as fs from "fs";
import * as path from "path";
import {
  summarizeEnrollment,
  formatEnrollmentLine,
  formatClassBreakdownLine,
  findClassBreakdown,
  summarizeFees,
  formatFeeLine,
  formatFeeShort,
  getTenantContextSnapshot,
  type EnrollmentSummary,
  type FeeFigures,
} from "@/lib/ai/tenant-snapshot";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { FeesRepository } from "@/repositories/fees.repository";

jest.mock("@/repositories/student.repository");
jest.mock("@/repositories/staff.repository");
jest.mock("@/repositories/fees.repository");

/**
 * N31 follow-up — Copilot / AI Assistant enrolment and fee figures must come
 * from the LIVE student list and fee records, never hardcoded numbers.
 *
 * Live defect (29 Nov 2026): the briefing stated "Enrollment: 50 active
 * students enrolled — Class 1: 45" when the live total was 49 (Class 1 = 44,
 * after a test student was deleted), and "Rs. 245,000 pending across
 * 49 accounts" while the dashboard fee card said Rs. 240,000.
 *
 * Every test below uses fixtures whose figures DIFFER from the old hardcoded
 * ones, so a test that passes proves derivation, not a copied constant.
 */

// The live defect fixture: 49 students — Class 1: 44 (A:15, B:15, C:14),
// Class 2: 4 (A:4), Class 10: 1 (A:1).
function students49(): any[] {
  const list: any[] = [];
  for (let i = 0; i < 15; i++) list.push({ classGrade: "Class 1", section: "A" });
  for (let i = 0; i < 15; i++) list.push({ classGrade: "Class 1", section: "B" });
  for (let i = 0; i < 14; i++) list.push({ classGrade: "Class 1", section: "C" });
  for (let i = 0; i < 4; i++) list.push({ classGrade: "Class 2", section: "A" });
  list.push({ classGrade: "Class 10", section: "A" });
  return list;
}

// 50 fee records — 1 paid Rs. 5,000 (Ahmed Shah), 49 pending Rs. 5,000 each.
function fees50(): any[] {
  const list: any[] = [
    { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
  ];
  for (let i = 0; i < 49; i++) {
    list.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" });
  }
  return list;
}

const nullEnrollment: EnrollmentSummary = { total: null, classes: [] };
const nullFees: FeeFigures = {
  totalRecords: null,
  totalCollected: 0,
  totalPending: 0,
  grossTotal: 0,
  pendingCount: 0,
  monthLabel: null,
};

describe("N31 follow-up: Copilot enrolment and fee figures come from live data", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("summarizeEnrollment", () => {
    it("derives the live total and per-class breakdown from the student list (49, not 50)", () => {
      const summary = summarizeEnrollment(students49());
      expect(summary.total).toBe(49);
      expect(summary.classes).toHaveLength(3);
      expect(summary.classes[0]).toEqual({
        label: "Class 1",
        total: 44,
        sections: [
          { section: "A", count: 15 },
          { section: "B", count: 15 },
          { section: "C", count: 14 },
        ],
      });
      expect(summary.classes[1]).toEqual({
        label: "Class 2",
        total: 4,
        sections: [{ section: "A", count: 4 }],
      });
      expect(summary.classes[2]).toEqual({
        label: "Class 10",
        total: 1,
        sections: [{ section: "A", count: 1 }],
      });
    });

    it("sorts classes numerically (Class 10 after Class 2, not after Class 1)", () => {
      const summary = summarizeEnrollment([
        { classGrade: "Class 10", section: "A" },
        { classGrade: "Class 2", section: "A" },
        { classGrade: "Class 1", section: "A" },
      ]);
      expect(summary.classes.map((c) => c.label)).toEqual(["Class 1", "Class 2", "Class 10"]);
    });

    it("returns total 0 with no classes for an empty list (never the old 50 fallback)", () => {
      const summary = summarizeEnrollment([]);
      expect(summary.total).toBe(0);
      expect(summary.classes).toEqual([]);
    });
  });

  describe("formatEnrollmentLine / formatClassBreakdownLine", () => {
    it("states the live total and Class 1 count (49 / 44 — not the old 50 / 45)", () => {
      const line = formatEnrollmentLine(summarizeEnrollment(students49()));
      expect(line).toBe(
        "Enrollment: 49 active students enrolled — Class 1: 44 students (Section A: 15, Section B: 15, Section C: 14), Class 2: 4 students (Section A: 4), Class 10: 1 student (Section A: 1)."
      );
      expect(line).not.toContain("50 active students");
      expect(line).not.toContain("Class 1: 45");
    });

    it("formats one class breakdown line", () => {
      expect(
        formatClassBreakdownLine({
          label: "Class 1",
          total: 44,
          sections: [
            { section: "A", count: 15 },
            { section: "B", count: 15 },
            { section: "C", count: 14 },
          ],
        })
      ).toBe("- Class 1: 44 students (Section A: 15, Section B: 15, Section C: 14)");
    });

    it("says unavailable when the student list could not be loaded", () => {
      expect(formatEnrollmentLine(nullEnrollment)).toContain("unavailable");
      expect(formatEnrollmentLine(nullEnrollment)).not.toContain("50");
    });

    it("says no students on file for an empty list", () => {
      expect(formatEnrollmentLine({ total: 0, classes: [] })).toContain("no students on file");
    });
  });

  describe("findClassBreakdown", () => {
    it("finds a class by free-text query", () => {
      const summary = summarizeEnrollment(students49());
      expect(findClassBreakdown(summary, "class 1")?.total).toBe(44);
      expect(findClassBreakdown(summary, "grade 2")?.total).toBe(4);
      expect(findClassBreakdown(summary, "10")?.total).toBe(1);
    });

    it("returns null for a class with no students or a query with no number", () => {
      const summary = summarizeEnrollment(students49());
      expect(findClassBreakdown(summary, "class 9")).toBeNull();
      expect(findClassBreakdown(summary, "class")).toBeNull();
    });
  });

  describe("summarizeFees (via shared computeFeeSummary)", () => {
    it("derives collected / pending / gross from the live fee records", () => {
      const figures = summarizeFees(fees50());
      expect(figures.totalRecords).toBe(50);
      expect(figures.totalCollected).toBe(5000);
      expect(figures.totalPending).toBe(245000);
      expect(figures.grossTotal).toBe(250000);
      expect(figures.pendingCount).toBe(49);
      expect(figures.monthLabel).toBe("November 2026");
    });

    it("changes the figures when the records change — proving derivation, not hardcoding", () => {
      const figures = summarizeFees([
        { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
        { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
        { status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" },
      ]);
      expect(figures.totalRecords).toBe(3);
      expect(figures.totalCollected).toBe(10000);
      expect(figures.totalPending).toBe(5000);
      expect(figures.pendingCount).toBe(1);
    });

    it("scopes two months of records to the labelled month — never both months summed", () => {
      // Live defect (6 Dec 2026): the briefing said "For December 2026,
      // Total fees assessed Rs 490,000 across 98 fee records" — November
      // + December combined under a December label. The figures must
      // describe the labelled month only.
      const records: any[] = [
        { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
      ];
      for (let i = 0; i < 48; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" });
      }
      for (let i = 0; i < 49; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "December 2026" });
      }
      const figures = summarizeFees(records);
      expect(figures.monthLabel).toBe("November 2026");
      expect(figures.totalRecords).toBe(49);
      expect(figures.totalCollected).toBe(5000);
      expect(figures.totalPending).toBe(240000);
      expect(figures.grossTotal).toBe(245000);
      expect(figures.pendingCount).toBe(48);
    });

    it("scopes to December when December is the most common month", () => {
      const records: any[] = [];
      for (let i = 0; i < 10; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" });
      }
      for (let i = 0; i < 49; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "December 2026" });
      }
      const figures = summarizeFees(records);
      expect(figures.monthLabel).toBe("December 2026");
      expect(figures.totalRecords).toBe(49);
      expect(figures.totalCollected).toBe(0);
      expect(figures.totalPending).toBe(245000);
      expect(figures.grossTotal).toBe(245000);
      expect(figures.pendingCount).toBe(49);
    });

    it("returns zero records for an empty list", () => {
      const figures = summarizeFees([]);
      expect(figures.totalRecords).toBe(0);
      expect(figures.totalCollected).toBe(0);
      expect(figures.totalPending).toBe(0);
      expect(figures.pendingCount).toBe(0);
      expect(figures.monthLabel).toBeNull();
    });
  });

  describe("formatFeeLine / formatFeeShort", () => {
    it("states the live fee figures for the month", () => {
      const line = formatFeeLine(summarizeFees(fees50()));
      expect(line).toContain("November 2026");
      expect(line).toContain("Rs. 250,000");
      expect(line).toContain("Rs. 5,000");
      expect(line).toContain("Rs. 245,000");
      expect(line).toContain("49 accounts");
      expect(line).not.toContain("Ahmed Shah");
      expect(line).not.toContain("RCP-202611-UWW1LV");
    });

    it("changes with the records — a second paid record moves collected to Rs. 10,000", () => {
      const line = formatFeeLine(
        summarizeFees([
          { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
          { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
          { status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" },
        ])
      );
      expect(line).toContain("Rs. 10,000");
      expect(line).toContain("Rs. 5,000");
    });

    it("says unavailable when the fee records could not be loaded", () => {
      expect(formatFeeLine(nullFees)).toContain("unavailable");
      expect(formatFeeShort(nullFees)).toContain("unavailable");
    });

    it("reports no fee records for an empty list", () => {
      expect(formatFeeLine(summarizeFees([]))).toContain("no fee records on file");
      expect(formatFeeShort(summarizeFees([]))).toContain("No fee records on file");
    });

    it("gives a short month fragment for greetings", () => {
      expect(formatFeeShort(summarizeFees(fees50()))).toBe(
        "November 2026 fees: Rs. 5,000 collected, Rs. 245,000 pending."
      );
    });

    it("never prints two months of figures under one month's label", () => {
      const records: any[] = [
        { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "November 2026" },
      ];
      for (let i = 0; i < 48; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "November 2026" });
      }
      for (let i = 0; i < 49; i++) {
        records.push({ status: "pending", amount: 5000, amountPaid: 0, feeMonth: "December 2026" });
      }
      const line = formatFeeLine(summarizeFees(records));
      expect(line).toContain("November 2026");
      expect(line).toContain("Rs. 245,000");
      expect(line).not.toContain("98 fee records");
      expect(line).not.toContain("490,000");
      expect(line).not.toContain("485,000");
    });
  });

  describe("getTenantContextSnapshot (mocked repositories)", () => {
    it("states the live enrolment and fee figures — never the old hardcoded ones", async () => {
      (StudentRepository.prototype.findAll as jest.Mock).mockResolvedValue(students49());
      (StaffRepository.prototype.findAll as jest.Mock).mockResolvedValue([]);
      (FeesRepository.prototype.findAll as jest.Mock).mockResolvedValue(fees50());

      const snapshot = await getTenantContextSnapshot("tenant_ghs_sahiwal");

      expect(snapshot).toContain("Enrolled Students: 49");
      expect(snapshot).toContain("- Class 1: 44 students (Section A: 15, Section B: 15, Section C: 14)");
      expect(snapshot).toContain("- Class 2: 4 students (Section A: 4)");
      expect(snapshot).toContain("- Class 10: 1 student (Section A: 1)");
      expect(snapshot).toContain("Total: 49 students");
      expect(snapshot).toContain("Assessed Fees: Rs. 250,000 across 50 fee records");
      expect(snapshot).toContain("Total Collected so far: Rs. 5,000");
      expect(snapshot).toContain("Total Pending: Rs. 245,000 (49 pending accounts)");

      expect(snapshot).not.toContain("Class 1: 45 students");
      expect(snapshot).not.toContain("50 active students enrolled");
      expect(snapshot).not.toContain("Assessed Monthly Fees: Rs. 250,000 (50 students");
      expect(snapshot).not.toContain("49 pending student records");
      expect(snapshot).not.toContain("RCP-202611-UWW1LV");
    });

    it("changes the snapshot when the data changes", async () => {
      (StudentRepository.prototype.findAll as jest.Mock).mockResolvedValue([
        { classGrade: "Class 1", section: "A" },
        { classGrade: "Class 1", section: "B" },
        { classGrade: "Class 2", section: "A" },
      ]);
      (StaffRepository.prototype.findAll as jest.Mock).mockResolvedValue([]);
      (FeesRepository.prototype.findAll as jest.Mock).mockResolvedValue([
        { status: "paid", amount: 5000, amountPaid: 5000, feeMonth: "December 2026" },
      ]);

      const snapshot = await getTenantContextSnapshot("tenant_ghs_sahiwal");
      expect(snapshot).toContain("Enrolled Students: 3");
      expect(snapshot).toContain("Class 1: 2 students (Section A: 1, Section B: 1)");
      expect(snapshot).toContain("Total Collected so far: Rs. 5,000");
      expect(snapshot).toContain("Total Pending: Rs. 0 (0 pending accounts)");
      expect(snapshot).not.toContain("Class 1: 45 students");
    });

    it("says unavailable — never a hardcoded number — when the lists fail to load", async () => {
      (StudentRepository.prototype.findAll as jest.Mock).mockRejectedValue(new Error("boom"));
      (StaffRepository.prototype.findAll as jest.Mock).mockResolvedValue([]);
      (FeesRepository.prototype.findAll as jest.Mock).mockRejectedValue(new Error("boom"));

      const snapshot = await getTenantContextSnapshot("tenant_ghs_sahiwal");
      expect(snapshot).toContain("Enrolled Students: unavailable");
      expect(snapshot).toContain("Enrollment breakdown unavailable");
      expect(snapshot).toContain("Fee figures unavailable");
      expect(snapshot).not.toContain("Class 1: 45 students");
      expect(snapshot).not.toContain("Rs. 250,000");
      expect(snapshot).not.toContain("Rs. 245,000");
    });
  });

  describe("source: no hardcoded enrolment/fee briefing lines remain", () => {
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

    it("agents fallback (Principal Copilot briefing) has no hardcoded enrolment/fee lines", () => {
      const src = read("app/api/v1/ai/agents/route.ts");
      expect(src).not.toContain("50 active students enrolled — Class 1: 45 students");
      expect(src).not.toContain("Rs. 245,000 pending across 49 accounts");
      expect(src).not.toContain("RCP-202611-UWW1LV");
    });

    it("chatbot fallback (AI Assistant answers) has no hardcoded enrolment/fee lines", () => {
      const src = read("app/api/v1/ai/chatbot/route.ts");
      expect(src).not.toContain("Class 1 currently has 45 enrolled students");
      expect(src).not.toContain("50 enrolled students across Class 1");
      expect(src).not.toContain("Rs. 245,000 pending across 49 students");
      expect(src).not.toContain("RCP-202611-UWW1LV");
    });

    it("agent accuracy guidelines defer to the live snapshot, not hardcoded numbers", () => {
      const principal = read("lib/ai/strategies/PrincipalAgent.ts");
      expect(principal).not.toContain("50 total students: Class 1: 45");
      expect(principal).not.toContain("Rs. 245,000 pending across 49 students");
      const teacher = read("lib/ai/strategies/TeacherAgent.ts");
      expect(teacher).not.toContain("Class 1 has 45 students");
      expect(teacher).not.toContain("Total school enrollment is 50 students");
      expect(teacher).not.toContain("Rs. 245,000 pending across 49 students");
    });

    it("tenant snapshot has no hardcoded enrolment/fee fallback lines", () => {
      const src = read("lib/ai/tenant-snapshot.ts");
      expect(src).not.toContain("Assessed Monthly Fees: Rs. 250,000 (50 students");
      expect(src).not.toContain("Total Pending: Rs. 245,000 (49 pending student records)");
      expect(src).not.toContain("Total Students: 50 (Class 1: 45");
      expect(src).not.toContain("Class 1: 45 students (Section A: 15, Section B: 15, Section C: 15)");
    });
  });
});
