import { formatAuditAction, formatActivityTime } from "@/lib/activity/recentActivity";

describe("formatAuditAction (M2)", () => {
  it("turns a dotted action into a readable label", () => {
    expect(formatAuditAction("student.created")).toBe("Student created");
    expect(formatAuditAction("fee.created")).toBe("Fee created");
    expect(formatAuditAction("behavior.recorded")).toBe("Behavior recorded");
    expect(formatAuditAction("syllabus.created")).toBe("Syllabus created");
  });

  it("handles single-word and underscored actions", () => {
    expect(formatAuditAction("login")).toBe("Login");
    expect(formatAuditAction("student_deleted")).toBe("Student deleted");
  });

  it("falls back to 'Activity' for missing or blank actions", () => {
    expect(formatAuditAction(undefined)).toBe("Activity");
    expect(formatAuditAction(null)).toBe("Activity");
    expect(formatAuditAction("")).toBe("Activity");
    expect(formatAuditAction("...")).toBe("Activity");
  });
});

describe("formatActivityTime (M2)", () => {
  it("formats an ISO timestamp in en-GB style", () => {
    // 28 Nov 2026 17:30 PKT == 12:30 UTC (test runner runs in UTC)
    expect(formatActivityTime("2026-11-28T12:30:00.000Z")).toBe("28 Nov 2026, 12:30 pm");
  });

  it("accepts a numeric epoch and a Date", () => {
    expect(formatActivityTime(Date.parse("2026-11-26T10:00:00.000Z"))).toBe("26 Nov 2026, 10:00 am");
    expect(formatActivityTime(new Date("2026-11-26T10:00:00.000Z"))).toBe("26 Nov 2026, 10:00 am");
  });

  it("returns 'N/A' for missing or unparseable timestamps", () => {
    expect(formatActivityTime(undefined)).toBe("N/A");
    expect(formatActivityTime(null)).toBe("N/A");
    expect(formatActivityTime("")).toBe("N/A");
    expect(formatActivityTime("not-a-date")).toBe("N/A");
    expect(formatActivityTime({})).toBe("N/A");
  });
});
