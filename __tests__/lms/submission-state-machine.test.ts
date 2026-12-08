// __tests__/lms/submission-state-machine.test.ts
// Assignment submission state machine (Top 10 #6):
// assigned → submitted → graded; teacher `reopen` moves graded → assigned.
import {
  canTransition,
  submissionStatus,
  isLateSubmission,
} from "@/lib/utils/lms-grading";

describe("canTransition", () => {
  test("assigned → submitted is the only forward move from assigned", () => {
    expect(canTransition("assigned", "submitted")).toBe(true);
    expect(canTransition("assigned", "graded")).toBe(false);
    expect(canTransition("assigned", "assigned")).toBe(false);
  });

  test("submitted → graded, or back to assigned (reopen before grading)", () => {
    expect(canTransition("submitted", "graded")).toBe(true);
    expect(canTransition("submitted", "assigned")).toBe(true);
    expect(canTransition("submitted", "submitted")).toBe(false);
  });

  test("graded → assigned only (teacher reopen); no direct re-grade jump", () => {
    expect(canTransition("graded", "assigned")).toBe(true);
    expect(canTransition("graded", "submitted")).toBe(false);
    expect(canTransition("graded", "graded")).toBe(false);
  });
});

describe("submissionStatus", () => {
  const assignment = { dueDate: "2026-12-10T00:00:00.000Z" };

  test("no submission → assigned", () => {
    expect(submissionStatus(assignment, null, new Date("2026-12-08T00:00:00Z"))).toEqual({
      status: "assigned",
      late: false,
    });
  });

  test("no submission past the due date → assigned (overdue flag)", () => {
    expect(submissionStatus(assignment, null, new Date("2026-12-11T00:00:00Z"))).toEqual({
      status: "assigned",
      late: true,
    });
  });

  test("submitted on time → submitted, not late", () => {
    expect(
      submissionStatus(assignment, { status: "submitted", submittedAt: "2026-12-09T10:00:00.000Z" })
    ).toEqual({ status: "submitted", late: false });
  });

  test("submitted after the due date → submitted + late", () => {
    expect(
      submissionStatus(assignment, { status: "submitted", submittedAt: "2026-12-11T10:00:00.000Z" })
    ).toEqual({ status: "submitted", late: true });
  });

  test("graded keeps its status and late flag", () => {
    expect(
      submissionStatus(assignment, { status: "graded", submittedAt: "2026-12-11T10:00:00.000Z" })
    ).toEqual({ status: "graded", late: true });
  });
});

describe("isLateSubmission", () => {
  test("no due date → never late", () => {
    expect(isLateSubmission({}, { submittedAt: new Date() })).toBe(false);
    expect(isLateSubmission({ dueDate: null }, { submittedAt: new Date() })).toBe(false);
  });

  test("submitted exactly at the due date → not late; one second after → late", () => {
    const due = { dueDate: "2026-12-10T00:00:00.000Z" };
    expect(isLateSubmission(due, { submittedAt: "2026-12-10T00:00:00.000Z" })).toBe(false);
    expect(isLateSubmission(due, { submittedAt: "2026-12-10T00:00:01.000Z" })).toBe(true);
  });
});
