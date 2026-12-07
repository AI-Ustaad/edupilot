// Adjustment Periods — pure engine tests (Dec 2026).
// Rules under test (user-confirmed 7 Dec 2026):
// - debtors first, oldest debt first;
// - one period per debtor per day, cap lifts to 4 in a shortage (debtors first);
// - no clash: free period only, never two classes in the same period;
// - a slot with no eligible teacher is uncovered, never force-filled.

import {
  planAdjustments,
  datesInRange,
  weekdayNameForDate,
  MAX_ADJUSTMENTS_PER_DAY,
} from "@/lib/adjustment/engine";
import type { AdjustmentCandidate, AdjustmentSlot } from "@/lib/adjustment/engine";

function slot(period: string, classGrade = "Class 1", section = "A"): AdjustmentSlot {
  return { date: "2026-12-07", day: "Monday", period, classGrade, section, subject: "English" };
}

function freeAll(): Set<string> {
  return new Set(["Monday|1", "Monday|2", "Monday|3", "Monday|5", "Monday|6", "Monday|7", "Monday|8"]);
}

function candidate(
  teacherId: string,
  opts: { debtRemaining?: number; firstOwedAt?: string | null; free?: Set<string>; assignedToday?: number } = {}
): AdjustmentCandidate {
  return {
    teacherId,
    teacherName: teacherId,
    debtRemaining: opts.debtRemaining ?? 0,
    firstOwedAt: opts.firstOwedAt ?? null,
    freePeriods: opts.free ?? freeAll(),
    assignedToday: opts.assignedToday ?? 0,
  };
}

describe("datesInRange / weekdayNameForDate", () => {
  test("lists every date in an inclusive range", () => {
    expect(datesInRange("2026-12-07", "2026-12-09")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
  });

  test("returns [] for an inverted or invalid range", () => {
    expect(datesInRange("2026-12-09", "2026-12-07")).toEqual([]);
    expect(datesInRange("not-a-date", "2026-12-07")).toEqual([]);
  });

  test("maps a Monday to Monday and a Saturday to null", () => {
    expect(weekdayNameForDate("2026-12-07")).toBe("Monday");
    expect(weekdayNameForDate("2026-12-05")).toBeNull();
    expect(weekdayNameForDate("bogus")).toBeNull();
  });
});

describe("planAdjustments — debtor priority", () => {
  test("a debtor is picked before a teacher who owes nothing", () => {
    const debtor = candidate("fahad", { debtRemaining: 3, firstOwedAt: "2026-12-01T00:00:00Z" });
    const free = candidate("hamza");
    const { assignments, uncovered } = planAdjustments([slot("1")], [free, debtor]);
    expect(uncovered).toEqual([]);
    expect(assignments).toHaveLength(1);
    expect(assignments[0].substituteTeacherId).toBe("fahad");
    expect(assignments[0].repaysDebt).toBe(true);
  });

  test("the oldest debt is repaid first", () => {
    const older = candidate("fahad", { debtRemaining: 2, firstOwedAt: "2026-12-01T00:00:00Z" });
    const newer = candidate("hamza", { debtRemaining: 5, firstOwedAt: "2026-12-03T00:00:00Z" });
    const { assignments } = planAdjustments([slot("1")], [newer, older]);
    expect(assignments[0].substituteTeacherId).toBe("fahad");
  });

  test("a non-debtor covers when no debtor is free in that period", () => {
    const debtor = candidate("fahad", {
      debtRemaining: 3,
      firstOwedAt: "2026-12-01T00:00:00Z",
      free: new Set(["Monday|2"]),
    });
    const free = candidate("hamza");
    const { assignments } = planAdjustments([slot("1")], [debtor, free]);
    expect(assignments[0].substituteTeacherId).toBe("hamza");
    expect(assignments[0].repaysDebt).toBe(false);
  });
});

describe("planAdjustments — one period per day, shortage to 4", () => {
  test("a debtor gets at most one period per day while others are free — and the shortage round is debtor-first", () => {
    const debtor = candidate("fahad", { debtRemaining: 5, firstOwedAt: "2026-12-01T00:00:00Z" });
    const other = candidate("hamza");
    const slots = [slot("1"), slot("2"), slot("3")];
    const { assignments, uncovered } = planAdjustments(slots, [debtor, other]);
    expect(uncovered).toEqual([]);
    const byTeacher = assignments.reduce<Record<string, number>>((acc, a) => {
      acc[a.substituteTeacherId] = (acc[a.substituteTeacherId] || 0) + 1;
      return acc;
    }, {});
    // Round 1: Fahad takes period 1, Hamza takes period 2 (one each). The
    // third slot has no one-per-day candidate left, so the shortage round
    // lifts the cap — debtors first, so Fahad takes it.
    expect(byTeacher.fahad).toBe(2);
    expect(byTeacher.hamza).toBe(1);
  });

  test("a lone candidate covers up to 4 periods in a shortage, the rest uncovered", () => {
    expect(MAX_ADJUSTMENTS_PER_DAY).toBe(4);
    const lone = candidate("fahad", { debtRemaining: 5, firstOwedAt: "2026-12-01T00:00:00Z" });
    const slots = [slot("1"), slot("2"), slot("3"), slot("5"), slot("6")];
    const { assignments, uncovered } = planAdjustments(slots, [lone]);
    expect(assignments).toHaveLength(4);
    expect(uncovered).toHaveLength(1);
    expect(uncovered[0].period).toBe("6");
    expect(assignments.every((a) => a.substituteTeacherId === "fahad")).toBe(true);
  });

  test("in a shortage debtors fill to 4 before a non-debtor takes a second period", () => {
    const debtor = candidate("fahad", { debtRemaining: 9, firstOwedAt: "2026-12-01T00:00:00Z" });
    const other = candidate("hamza");
    const slots = [slot("1"), slot("2"), slot("3"), slot("5"), slot("6"), slot("7")];
    const { assignments, uncovered } = planAdjustments(slots, [debtor, other]);
    expect(uncovered).toEqual([]);
    const byTeacher = assignments.reduce<Record<string, number>>((acc, a) => {
      acc[a.substituteTeacherId] = (acc[a.substituteTeacherId] || 0) + 1;
      return acc;
    }, {});
    expect(byTeacher.fahad).toBe(4);
    expect(byTeacher.hamza).toBe(2);
  });

  test("a teacher who already has an adjustment today counts toward the one-per-day cap", () => {
    const debtor = candidate("fahad", { debtRemaining: 5, firstOwedAt: "2026-12-01T00:00:00Z", assignedToday: 1 });
    const other = candidate("hamza");
    const { assignments } = planAdjustments([slot("1")], [debtor, other]);
    // Fahad already repaid one today, so the fresh slot goes to Hamza.
    expect(assignments[0].substituteTeacherId).toBe("hamza");
  });
});

describe("planAdjustments — no clash, uncovered", () => {
  test("a teacher is never assigned to a period where they teach their own class", () => {
    const busy = candidate("fahad", { free: new Set(["Monday|2"]) });
    const { assignments, uncovered } = planAdjustments([slot("1")], [busy]);
    expect(assignments).toEqual([]);
    expect(uncovered).toHaveLength(1);
  });

  test("a teacher is never in two classrooms in the same period", () => {
    const teacher = candidate("fahad");
    const slots = [slot("2", "Class 1", "A"), slot("2", "Class 1", "B")];
    const { assignments, uncovered } = planAdjustments(slots, [teacher]);
    // Round 1 takes the first slot; the second slot has no other teacher,
    // so it goes to the shortage round — but the same period is already
    // taken by this teacher, so it stays uncovered.
    expect(assignments).toHaveLength(1);
    expect(uncovered).toHaveLength(1);
    expect(uncovered[0].section).toBe("B");
  });

  test("every slot is uncovered when no candidate is free", () => {
    const { assignments, uncovered } = planAdjustments([slot("1"), slot("2")], []);
    expect(assignments).toEqual([]);
    expect(uncovered).toHaveLength(2);
  });
});
