import {
  ReportBuilderService,
  validateDefinition,
  resolveColumns,
  toCSV,
  reportFileName,
  REPORT_COLUMNS,
} from "@/services/report-builder.service";

describe("validateDefinition", () => {
  it("accepts a minimal valid definition", () => {
    expect(validateDefinition({ name: "Monthly fees", type: "fees" })).toEqual([]);
  });

  it("requires a name and a known type", () => {
    expect(validateDefinition({ name: "  ", type: "fees" })).toContain("Name is required");
    expect(validateDefinition({ name: "x", type: "nope" })[0]).toMatch(/Type must be one of/);
  });

  it("rejects columns the type does not have", () => {
    const errors = validateDefinition({ name: "x", type: "fees", columns: ["studentName", "bogus"] });
    expect(errors).toContain('Unknown column "bogus" for type "fees"');
  });

  it("rejects an invalid recipient email on an enabled schedule", () => {
    const errors = validateDefinition({
      name: "x",
      type: "attendance",
      schedule: { frequency: "daily", recipients: ["not-an-email"], enabled: true },
    });
    expect(errors).toContain("Invalid recipient email: not-an-email");
  });

  it("requires at least one recipient for an enabled schedule", () => {
    const errors = validateDefinition({
      name: "x",
      type: "attendance",
      schedule: { frequency: "daily", recipients: [], enabled: true },
    });
    expect(errors).toContain("An enabled schedule needs at least one recipient email");
  });

  it("rejects out-of-range weekly/monthly schedule days", () => {
    expect(
      validateDefinition({
        name: "x",
        type: "attendance",
        schedule: { frequency: "weekly", dayOfWeek: 7, recipients: ["a@b.com"], enabled: true },
      })
    ).toContain("dayOfWeek must be 0 (Sunday) – 6 (Saturday)");
    expect(
      validateDefinition({
        name: "x",
        type: "attendance",
        schedule: { frequency: "monthly", dayOfMonth: 31, recipients: ["a@b.com"], enabled: true },
      })
    ).toContain("dayOfMonth must be 1 – 28");
  });
});

describe("resolveColumns / toCSV / reportFileName", () => {
  it("returns all columns when none are requested", () => {
    const def: any = { type: "fees", columns: [] };
    expect(resolveColumns(def)).toEqual(REPORT_COLUMNS.fees);
  });

  it("returns only the requested columns, in requested order, dropping unknowns", () => {
    const def: any = { type: "fees", columns: ["status", "studentName", "nope"] };
    expect(resolveColumns(def).map((c) => c.key)).toEqual(["status", "studentName"]);
  });

  it("escapes commas, quotes and newlines in CSV cells", () => {
    const csv = toCSV(
      [
        { key: "name", label: "Student" },
        { key: "note", label: "Note" },
      ],
      [
        { name: 'Ali, "A" Ahmed', note: "line1\nline2" },
        { name: "Sara", note: "plain" },
      ]
    );
    expect(csv).toBe('Student,Note\n"Ali, ""A"" Ahmed","line1\nline2"\nSara,plain');
  });

  it("builds a safe slug filename", () => {
    expect(reportFileName({ name: "Monthly Fees!", type: "fees" } as any, "2026-12-08")).toBe(
      "monthly-fees-2026-12-08.csv"
    );
  });
});

describe("ReportBuilderService.buildReport", () => {
  const students = [
    { id: "s1", fullName: "Ali Ahmed", classGrade: "Class 1", section: "A", rollNumber: 1, fatherName: "Ahmed", status: "active" },
    { id: "s2", fullName: "Sara Khan", classGrade: "Class 2", section: "B", rollNumber: 2, fatherName: "Khan", status: "active" },
  ];

  function serviceWith(overrides: any = {}) {
    const studentRepo: any = { findAll: jest.fn().mockResolvedValue(students) };
    const attendanceRepo: any = {
      findWithFilters: jest.fn().mockResolvedValue([
        { studentName: "Ali Ahmed", classGrade: "Class 1", date: "2026-12-01", status: "Present" },
        { studentName: "Sara Khan", classGrade: "Class 2", date: "2026-12-01", status: "Absent" },
      ]),
    };
    const feesRepo: any = {
      findWithFilters: jest.fn().mockResolvedValue([
        { studentId: "s1", studentName: "Ali Ahmed", feeMonth: "December 2026", totalAmount: 5000, paidAmount: 0, status: "unpaid", dueDate: "2026-12-10" },
      ]),
    };
    const marksRepo: any = {
      findWithFilters: jest.fn().mockResolvedValue([
        { studentId: "s1", subject: "Math", term: "Mid Term", totalMarks: 100, marksObtained: 80, grade: "A" },
      ]),
    };
    const earlyWarning: any = {
      runEarlyWarning: jest.fn().mockResolvedValue([
        { studentId: "s2", studentName: "Sara Khan", classGrade: "Class 2", reasons: ["fee-overdue"], attendanceRate: 80, markedDays: 10, overdueFees: 1, overdueAmount: 5000, marksDrop: null },
      ]),
    };
    return new ReportBuilderService(
      overrides.studentRepo ?? studentRepo,
      overrides.attendanceRepo ?? attendanceRepo,
      overrides.feesRepo ?? feesRepo,
      overrides.marksRepo ?? marksRepo,
      overrides.earlyWarning ?? earlyWarning
    );
  }

  it("builds a students report and filters by class", async () => {
    const service = serviceWith();
    const report = await service.buildReport("t1", { type: "students", filters: { classGrade: "Class 1" } } as any);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].name).toBe("Ali Ahmed");
  });

  it("builds a fees report with the outstanding balance", async () => {
    const service = serviceWith();
    const report = await service.buildReport("t1", { type: "fees", filters: {} } as any);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].outstanding).toBe(5000);
    expect(report.rows[0].studentName).toBe("Ali Ahmed");
  });

  it("builds a marks report with a computed percentage", async () => {
    const service = serviceWith();
    const report = await service.buildReport("t1", { type: "marks", filters: { term: "Mid Term" } } as any);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].percentage).toBe(80);
  });

  it("builds an early-warning report from the flags", async () => {
    const service = serviceWith();
    const report = await service.buildReport("t1", { type: "early-warning", filters: {} } as any);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].studentName).toBe("Sara Khan");
    expect(report.rows[0].reasons).toBe("fee-overdue");
  });

  it("throws on an unknown report type", async () => {
    const service = serviceWith();
    await expect(service.buildReport("t1", { type: "nope" } as any)).rejects.toThrow("Unknown report type");
  });
});
