import {
  ScheduledReportService,
  isReportDue,
  scheduledRunDedupeKey,
} from "@/services/scheduled-report.service";

// 2026-12-08 is a Tuesday (getUTCDay() === 2).
const TUESDAY_06UTC = new Date("2026-12-08T06:00:00Z");
const WEDNESDAY_06UTC = new Date("2026-12-09T06:00:00Z");

function definition(overrides: any = {}) {
  return {
    id: "def-1",
    tenantId: "tenant-1",
    name: "Daily attendance",
    type: "attendance",
    schedule: { frequency: "daily", recipients: ["admin@school.com"], enabled: true },
    ...overrides,
  };
}

describe("isReportDue", () => {
  it("daily is due every day", () => {
    expect(isReportDue(definition(), TUESDAY_06UTC)).toBe(true);
    expect(isReportDue(definition(), WEDNESDAY_06UTC)).toBe(true);
  });

  it("weekly is due only on its configured weekday", () => {
    const weekly = definition({
      schedule: { frequency: "weekly", dayOfWeek: 2, recipients: ["a@b.com"], enabled: true },
    });
    expect(isReportDue(weekly, TUESDAY_06UTC)).toBe(true);
    expect(isReportDue(weekly, WEDNESDAY_06UTC)).toBe(false);
  });

  it("monthly is due only on its configured day of month", () => {
    const monthly = definition({
      schedule: { frequency: "monthly", dayOfMonth: 8, recipients: ["a@b.com"], enabled: true },
    });
    expect(isReportDue(monthly, TUESDAY_06UTC)).toBe(true);
    expect(isReportDue(monthly, WEDNESDAY_06UTC)).toBe(false);
  });

  it("disabled, unscheduled, or recipient-less definitions are never due", () => {
    expect(
      isReportDue(definition({ schedule: { frequency: "daily", recipients: ["a@b.com"], enabled: false } }), TUESDAY_06UTC)
    ).toBe(false);
    expect(
      isReportDue(definition({ schedule: { frequency: "none", recipients: ["a@b.com"], enabled: true } }), TUESDAY_06UTC)
    ).toBe(false);
    expect(
      isReportDue(definition({ schedule: { frequency: "daily", recipients: [], enabled: true } }), TUESDAY_06UTC)
    ).toBe(false);
  });

  it("dedupe keys are definition + UTC date", () => {
    expect(scheduledRunDedupeKey("def-1", TUESDAY_06UTC)).toBe("def-1:2026-12-08");
    expect(scheduledRunDedupeKey("def-1", WEDNESDAY_06UTC)).toBe("def-1:2026-12-09");
  });
});

describe("ScheduledReportService.runDueReports", () => {
  function serviceWith(overrides: any = {}) {
    const tenantRepo: any = { listAll: jest.fn().mockResolvedValue([{ id: "tenant-1" }]) };
    const definitionRepo: any = {
      listScheduled: jest.fn().mockResolvedValue([definition()]),
    };
    const runRepo: any = {
      findCompletedByDedupeKey: jest.fn().mockResolvedValue(null),
      record: jest.fn().mockResolvedValue("run-1"),
    };
    const builder: any = {
      buildReport: jest.fn().mockResolvedValue({
        columns: [{ key: "studentName", label: "Student" }],
        rows: [{ studentName: "Ali Ahmed" }],
      }),
    };
    const sender = jest.fn().mockResolvedValue({ success: true, id: "msg-1" });
    const service = new ScheduledReportService(tenantRepo, definitionRepo, runRepo, builder, sender);
    return { service, tenantRepo, definitionRepo, runRepo, builder, sender };
  }

  it("builds, emails the CSV attachment to every recipient, and records a completed run", async () => {
    const { service, runRepo, sender } = serviceWith();
    const result = await service.runDueReports(TUESDAY_06UTC);

    expect(result).toEqual({ processed: 1, sent: 1, skippedDuplicate: 0, failed: 0 });
    expect(sender).toHaveBeenCalledTimes(1);
    const [to, subject, html, options] = (sender as jest.Mock).mock.calls[0];
    expect(to).toBe("admin@school.com");
    expect(subject).toContain("Daily attendance");
    expect(html).toContain("1 row(s)");
    expect(options.attachments).toHaveLength(1);
    expect(options.attachments[0].filename).toBe("daily-attendance-2026-12-08.csv");
    expect(options.attachments[0].contentType).toBe("text/csv");
    const csv = Buffer.from(options.attachments[0].content, "base64").toString("utf-8");
    expect(csv).toBe("Student\nAli Ahmed");

    expect(runRepo.record).toHaveBeenCalledTimes(1);
    const recorded = (runRepo.record as jest.Mock).mock.calls[0][0];
    expect(recorded.status).toBe("completed");
    expect(recorded.rowCount).toBe(1);
    expect(recorded.emailed).toBe(1);
    expect(recorded.dedupeKey).toBe("def-1:2026-12-08");
    expect(recorded.triggeredBy).toBe("schedule");
  });

  it("skips a definition that already has a completed run today (dedupe)", async () => {
    const { service, runRepo, sender, builder } = serviceWith();
    (runRepo.findCompletedByDedupeKey as jest.Mock).mockResolvedValue({ id: "run-0", status: "completed" });

    const result = await service.runDueReports(TUESDAY_06UTC);

    expect(result.skippedDuplicate).toBe(1);
    expect(result.processed).toBe(0);
    expect(sender).not.toHaveBeenCalled();
    expect(builder.buildReport).not.toHaveBeenCalled();
    expect(runRepo.record).not.toHaveBeenCalled();
  });

  it("does not run definitions whose day does not match", async () => {
    const { service, definitionRepo, sender } = serviceWith();
    (definitionRepo.listScheduled as jest.Mock).mockResolvedValue([
      definition({ schedule: { frequency: "weekly", dayOfWeek: 3, recipients: ["a@b.com"], enabled: true } }),
    ]);
    const result = await service.runDueReports(TUESDAY_06UTC);
    expect(result.processed).toBe(0);
    expect(sender).not.toHaveBeenCalled();
  });

  it("records a failed run when every send fails, and still counts the failure", async () => {
    const { service, runRepo, sender } = serviceWith();
    (sender as jest.Mock).mockResolvedValue({ success: false, error: "SMTP down" });

    const result = await service.runDueReports(TUESDAY_06UTC);

    expect(result.sent).toBe(0);
    expect(result.failed).toBe(1);
    const recorded = (runRepo.record as jest.Mock).mock.calls[0][0];
    expect(recorded.status).toBe("failed");
    expect(recorded.error).toBe("SMTP down");
  });

  it("records a failed run when the build itself throws", async () => {
    const { service, runRepo, builder, sender } = serviceWith();
    (builder.buildReport as jest.Mock).mockRejectedValue(new Error("Firestore unavailable"));

    const result = await service.runDueReports(TUESDAY_06UTC);

    expect(result.failed).toBe(1);
    expect(sender).not.toHaveBeenCalled();
    const recorded = (runRepo.record as jest.Mock).mock.calls[0][0];
    expect(recorded.status).toBe("failed");
    expect(recorded.error).toBe("Firestore unavailable");
  });

  it("sends an early-warning digest whose body names the flagged count", async () => {
    const { service, definitionRepo, builder, sender } = serviceWith();
    (definitionRepo.listScheduled as jest.Mock).mockResolvedValue([
      definition({ name: "At-risk students", type: "early-warning" }),
    ]);
    (builder.buildReport as jest.Mock).mockResolvedValue({
      columns: [{ key: "studentName", label: "Student" }],
      rows: [{ studentName: "Ali" }, { studentName: "Sara" }],
    });

    await service.runDueReports(TUESDAY_06UTC);

    const html = (sender as jest.Mock).mock.calls[0][2];
    expect(html).toContain("2 student(s) flagged");
  });
});
