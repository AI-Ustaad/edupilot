// __tests__/lms/lms-grading.test.ts
// Pure grading maths for the LMS (Top 10 #6) — no mocks needed.
import {
  autoGradeQuestion,
  gradeAttempt,
  gradeFromPercentage,
  questionMaxMarks,
} from "@/lib/utils/lms-grading";

describe("autoGradeQuestion — single answer", () => {
  const q = { id: "q1", type: "single" as const, marks: 2, correct: "Paris", options: ["Paris", "London", "Rome"] };

  test("exact match earns full marks", () => {
    expect(autoGradeQuestion(q, "Paris")).toEqual({ questionId: "q1", selected: "Paris", earned: 2, max: 2, correct: true });
  });

  test("wrong answer earns 0", () => {
    expect(autoGradeQuestion(q, "London").earned).toBe(0);
    expect(autoGradeQuestion(q, "London").correct).toBe(false);
  });

  test("unanswered earns 0", () => {
    expect(autoGradeQuestion(q, undefined).earned).toBe(0);
    expect(autoGradeQuestion(q, "").earned).toBe(0);
    expect(autoGradeQuestion(q, null).earned).toBe(0);
  });

  test("marks default to 1 when not set", () => {
    expect(questionMaxMarks({ id: "x", correct: "a" })).toBe(1);
    expect(autoGradeQuestion({ id: "x", correct: "a" }, "a").earned).toBe(1);
  });
});

describe("autoGradeQuestion — multi answer (partial credit)", () => {
  const q = {
    id: "q2",
    type: "multi" as const,
    marks: 4,
    correct: ["A", "B"],
    options: ["A", "B", "C", "D"],
  };

  test("all correct picks earn full marks", () => {
    const r = autoGradeQuestion(q, ["A", "B"]);
    expect(r.earned).toBe(4);
    expect(r.correct).toBe(true);
  });

  test("half the correct picks earn half the marks (partial)", () => {
    const r = autoGradeQuestion(q, ["A"]);
    expect(r.earned).toBe(2);
    expect(r.correct).toBe("partial");
  });

  test("a wrong pick reduces the credit (penalty), never below 0", () => {
    // 1 of 2 correct = 2 marks, minus 1 wrong pick of 4 options = 1 mark → 1
    const r = autoGradeQuestion(q, ["A", "C"]);
    expect(r.earned).toBe(1);
    expect(r.correct).toBe("partial");
    // All wrong picks: 0 - penalty, floored at 0
    expect(autoGradeQuestion(q, ["C", "D"]).earned).toBe(0);
  });

  test("unanswered multi earns 0", () => {
    expect(autoGradeQuestion(q, []).earned).toBe(0);
  });
});

describe("gradeAttempt", () => {
  const questions = [
    { id: "q1", type: "single" as const, marks: 2, correct: "Paris", options: ["Paris", "London"] },
    { id: "q2", type: "multi" as const, marks: 4, correct: ["A", "B"], options: ["A", "B", "C", "D"] },
    { id: "q3", type: "single" as const, marks: 1, correct: "4", options: ["3", "4"] },
  ];

  test("all right → 100% and A+", () => {
    const g = gradeAttempt(questions, { q1: "Paris", q2: ["A", "B"], q3: "4" });
    expect(g).toMatchObject({ earned: 7, total: 7, percentage: 100, grade: "A+" });
    expect(g.perQuestion).toHaveLength(3);
  });

  test("all wrong → 0% and F", () => {
    const g = gradeAttempt(questions, { q1: "London", q2: ["C"], q3: "3" });
    expect(g).toMatchObject({ earned: 0, total: 7, percentage: 0, grade: "F" });
  });

  test("partial multi + one right → mixed percentage, rounded like QuizService", () => {
    // q1 right (2) + q2 half (2) + q3 unanswered (0) = 4/7 → 57%
    const g = gradeAttempt(questions, { q1: "Paris", q2: ["A"] });
    expect(g.earned).toBe(4);
    expect(g.percentage).toBe(57);
    expect(g.grade).toBe("D");
  });

  test("unanswered questions score 0 and still count in the total", () => {
    const g = gradeAttempt(questions, {});
    expect(g).toMatchObject({ earned: 0, total: 7, percentage: 0 });
  });

  test("answers are resolved by questionId, not position", () => {
    const g = gradeAttempt(questions, { q3: "4", q1: "Paris", q2: ["A", "B"] });
    expect(g.earned).toBe(7);
  });
});

describe("gradeFromPercentage — BISE boundaries", () => {
  test("90 → A+, 80 → A, 70 → B, 60 → C, 50 → D, 49 → F", () => {
    expect(gradeFromPercentage(90)).toBe("A+");
    expect(gradeFromPercentage(80)).toBe("A");
    expect(gradeFromPercentage(70)).toBe("B");
    expect(gradeFromPercentage(60)).toBe("C");
    expect(gradeFromPercentage(50)).toBe("D");
    expect(gradeFromPercentage(49)).toBe("F");
  });
});
