import { formatAuditAction, formatActivityTime } from "@/lib/activity/recentActivity";

// en-GB short month names, in calendar order.
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Expected "28 Nov 2026, 05:30 pm" rendering of an instant in the RUNNER's
 * local timezone — the same zone formatActivityTime renders in, since it
 * passes no `timeZone` to Intl.DateTimeFormat (the dashboard shows local
 * time). Built from the Date's local components instead of hardcoding a
 * UTC wall-clock time, so the expectation holds under any TZ (UTC, PKT,
 * ...). It still pins the format exactly: 2-digit day, short month,
 * year, comma, 2-digit 12-hour time, lowercase am/pm.
 */
function expectedLocalTime(value: string | number | Date): string {
  const d = new Date(value);
  const h24 = d.getHours();
  const h12 = h24 % 12 || 12;
  const ampm = h24 < 12 ? "am" : "pm";
  const day = String(d.getDate()).padStart(2, "0");
  const hour = String(h12).padStart(2, "0");
  const minute = String(d.getMinutes()).padStart(2, "0");
  return `${day} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}, ${hour}:${minute} ${ampm}`;
}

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
    // 28 Nov 2026 12:30 UTC == 17:30 PKT: the rendered wall-clock time
    // follows the runner's local timezone.
    expect(formatActivityTime("2026-11-28T12:30:00.000Z")).toBe(
      expectedLocalTime("2026-11-28T12:30:00.000Z")
    );
  });

  it("accepts a numeric epoch and a Date", () => {
    expect(formatActivityTime(Date.parse("2026-11-26T10:00:00.000Z"))).toBe(
      expectedLocalTime("2026-11-26T10:00:00.000Z")
    );
    expect(formatActivityTime(new Date("2026-11-26T10:00:00.000Z"))).toBe(
      expectedLocalTime("2026-11-26T10:00:00.000Z")
    );
  });

  it("returns 'N/A' for missing or unparseable timestamps", () => {
    expect(formatActivityTime(undefined)).toBe("N/A");
    expect(formatActivityTime(null)).toBe("N/A");
    expect(formatActivityTime("")).toBe("N/A");
    expect(formatActivityTime("not-a-date")).toBe("N/A");
    expect(formatActivityTime({})).toBe("N/A");
  });
});
