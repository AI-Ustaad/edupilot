// Instalment maths + plan rules (feature #3).
import {
  InstalmentService,
  addMonths,
  splitAmount,
} from "@/services/instalment.service";

describe("splitAmount", () => {
  it("splits evenly with no remainder", () => {
    expect(splitAmount(9000, 3)).toEqual([3000, 3000, 3000]);
  });

  it("puts the remainder on the LAST instalment and always sums to the total", () => {
    expect(splitAmount(5000, 3)).toEqual([1666, 1666, 1668]);
    expect(splitAmount(10000, 3)).toEqual([3333, 3333, 3334]);
    expect(splitAmount(100, 3)).toEqual([33, 33, 34]);
    for (const [total, count] of [[5000, 3], [7777, 5], [12345, 12], [5000, 2]] as const) {
      const parts = splitAmount(total, count);
      expect(parts).toHaveLength(count);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.min(...parts)).toBeGreaterThan(0);
    }
  });

  it("rejects counts outside 2–12 and non-positive totals", () => {
    expect(() => splitAmount(5000, 1)).toThrow(/between 2 and 12/);
    expect(() => splitAmount(5000, 13)).toThrow(/between 2 and 12/);
    expect(() => splitAmount(0, 3)).toThrow(/positive/);
    expect(() => splitAmount(1, 3)).toThrow(/too small/);
  });
});

describe("addMonths", () => {
  it("adds calendar months and clamps day overflow", () => {
    expect(addMonths("2026-12-08", 1)).toBe("2027-01-08");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 2)).toBe("2027-02-15");
  });
});

describe("InstalmentService.createPlan", () => {
  const fee = {
    id: "fee-1",
    studentId: "student-1",
    studentName: "Ali Ahmed",
    feeMonth: "December 2026",
    amount: 5000,
    amountPaid: 0,
    amountDue: 5000,
    status: "Pending",
  };

  function setup(feeOverrides: any = {}, existingPlan: any = null) {
    const mockFeesRepo: any = { findById: jest.fn().mockResolvedValue({ ...fee, ...feeOverrides }) };
    const created: any = {};
    const mockPlansRepo: any = {
      findActiveByFeeId: jest.fn().mockResolvedValue(existingPlan),
      setWithId: jest.fn().mockImplementation(async (_id: string, doc: any) => {
        Object.assign(created, doc);
      }),
      findById: jest.fn().mockImplementation(async () => ({ ...created, id: created.id || "plan_fee-1_x" })),
    };
    return { service: new InstalmentService(mockPlansRepo, mockFeesRepo), mockPlansRepo, created };
  }

  it("creates a plan whose instalments sum to the outstanding balance", async () => {
    const { service, created } = setup();
    const plan = await service.createPlan({
      tenantId: "tenant-1",
      feeId: "fee-1",
      instalmentCount: 3,
      firstDueDate: "2026-12-10",
      createdBy: "admin-1",
    });
    expect(plan.instalments).toHaveLength(3);
    expect(plan.instalments.map((i) => i.amount)).toEqual([1666, 1666, 1668]);
    expect(plan.instalments.map((i) => i.dueDate)).toEqual(["2026-12-10", "2027-01-10", "2027-02-10"]);
    expect(plan.totalAmount).toBe(5000);
    expect(plan.status).toBe("active");
    expect(created.instalments).toHaveLength(3);
  });

  it("refuses a second active plan for the same fee", async () => {
    const { service } = setup({}, { id: "plan-old", status: "active" });
    await expect(
      service.createPlan({ tenantId: "tenant-1", feeId: "fee-1", instalmentCount: 3, firstDueDate: "2026-12-10" })
    ).rejects.toThrow(/already exists/);
  });

  it("refuses to split an already-paid fee", async () => {
    const { service } = setup({ status: "paid", amountPaid: 5000, amountDue: 0 });
    await expect(
      service.createPlan({ tenantId: "tenant-1", feeId: "fee-1", instalmentCount: 3, firstDueDate: "2026-12-10" })
    ).rejects.toThrow(/already paid/);
  });

  it("refuses a fee with no outstanding balance", async () => {
    const { service } = setup({ amountDue: 0, amount: 5000, amountPaid: 5000, status: "partial" });
    await expect(
      service.createPlan({ tenantId: "tenant-1", feeId: "fee-1", instalmentCount: 3, firstDueDate: "2026-12-10" })
    ).rejects.toThrow(/no outstanding balance/);
  });
});
