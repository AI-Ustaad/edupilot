// __tests__/lib/staff/planLimit.test.ts
// Add Staff plan-limit pre-check (3 Dec 2026 audit): the form must say
// the plan is full before the user fills it in.
import { resolveStaffPlanLimit } from "@/lib/staff/planLimit";

describe("resolveStaffPlanLimit", () => {
  it("reports at-limit with an honest message at 10/10 on the Free plan", () => {
    const status = resolveStaffPlanLimit({
      planId: "free",
      plan: { id: "free", name: "Free", maxStaff: 10, maxStudents: 50 },
      usage: { students: 49, staff: 10, aiCalls: 0 },
    });
    expect(status.known).toBe(true);
    expect(status.atLimit).toBe(true);
    expect(status.staffUsed).toBe(10);
    expect(status.maxStaff).toBe(10);
    expect(status.message).toContain("Staff limit reached (10/10)");
    expect(status.message).toContain("Free");
  });

  it("reports room to add below the limit", () => {
    const status = resolveStaffPlanLimit({
      planId: "free",
      plan: { id: "free", name: "Free", maxStaff: 10 },
      usage: { staff: 9 },
    });
    expect(status.known).toBe(true);
    expect(status.atLimit).toBe(false);
    expect(status.message).toBeNull();
  });

  it("falls back to limits.staff when the plan object lacks maxStaff", () => {
    const status = resolveStaffPlanLimit({
      planId: "starter",
      plan: { id: "starter", name: "Starter" },
      limits: { staff: 50 },
      usage: { staff: 50 },
    });
    expect(status.known).toBe(true);
    expect(status.atLimit).toBe(true);
    expect(status.maxStaff).toBe(50);
  });

  it("fails open (unknown, not at-limit) when the payload lacks the numbers", () => {
    expect(resolveStaffPlanLimit(null).known).toBe(false);
    expect(resolveStaffPlanLimit(null).atLimit).toBe(false);
    expect(resolveStaffPlanLimit({ usage: {} }).known).toBe(false);
    expect(resolveStaffPlanLimit({ plan: { maxStaff: 10 } }).known).toBe(false);
  });
});
