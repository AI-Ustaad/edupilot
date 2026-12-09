// __tests__/lms/attempt-window.test.ts
// Timed exam attempt window (Top 10 #6): startedAt + durationMinutes,
// enforced server-side — the client countdown is display-only.
import {
  attemptExpiresAt,
  isAttemptWithinWindow,
  remainingSeconds,
} from "@/lib/utils/lms-grading";

const START = new Date("2026-12-08T10:00:00.000Z");

describe("attemptExpiresAt", () => {
  test("30 minutes after start", () => {
    expect(attemptExpiresAt(START, 30).toISOString()).toBe("2026-12-08T10:30:00.000Z");
  });

  test("accepts an ISO string start", () => {
    expect(attemptExpiresAt("2026-12-08T10:00:00.000Z", 10).toISOString()).toBe("2026-12-08T10:10:00.000Z");
  });
});

describe("isAttemptWithinWindow", () => {
  test("inside the window → true (including exactly at expiry)", () => {
    expect(isAttemptWithinWindow(START, 30, new Date("2026-12-08T10:29:59.000Z"))).toBe(true);
    expect(isAttemptWithinWindow(START, 30, new Date("2026-12-08T10:30:00.000Z"))).toBe(true);
  });

  test("one second past expiry → false", () => {
    expect(isAttemptWithinWindow(START, 30, new Date("2026-12-08T10:30:01.000Z"))).toBe(false);
  });

  test("before the start → true (window check is an upper bound only)", () => {
    expect(isAttemptWithinWindow(START, 30, new Date("2026-12-08T09:59:59.000Z"))).toBe(true);
  });
});

describe("remainingSeconds", () => {
  test("counts down from the full duration", () => {
    expect(remainingSeconds(START, 30, new Date("2026-12-08T10:00:00.000Z"))).toBe(1800);
    expect(remainingSeconds(START, 30, new Date("2026-12-08T10:15:30.000Z"))).toBe(870);
  });

  test("never goes below 0 after expiry", () => {
    expect(remainingSeconds(START, 30, new Date("2026-12-08T11:00:00.000Z"))).toBe(0);
  });
});
