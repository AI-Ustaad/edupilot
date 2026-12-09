// Instalment due + overdue reminders (feature #3): routing through the #2
// alert system, with a stable dedupeKey per instalment so the daily job
// never re-mails the same reminder.
import { PaymentReminderService } from "@/services/payment-reminder.service";

const planDueSoon = {
  id: "plan-1",
  feeId: "fee-1",
  studentId: "student-1",
  studentName: "Ali Ahmed",
  feeMonth: "December 2026",
  totalAmount: 5000,
  paidAmount: 0,
  instalmentCount: 3,
  status: "active",
  instalments: [
    { id: "plan-1-inst-1", number: 1, amount: 1666, dueDate: "2026-12-10", status: "due" },
    { id: "plan-1-inst-2", number: 2, amount: 1666, dueDate: "2027-01-10", status: "due" },
    { id: "plan-1-inst-3", number: 3, amount: 1668, dueDate: "2027-02-10", status: "due" },
  ],
};

describe("PaymentReminderService", () => {
  let mocks: any;

  function setup(plans: any[], config: any = { remindersEnabled: true }) {
    mocks = {
      plansRepo: {
        listActiveByTenant: jest.fn().mockResolvedValue(plans),
        update: jest.fn().mockResolvedValue(undefined),
      },
      feesRepo: {
        findById: jest.fn().mockResolvedValue({
          id: "fee-1",
          studentId: "student-1",
          studentName: "Ali Ahmed",
          feeMonth: "December 2026",
          amount: 5000,
          amountPaid: 0,
          amountDue: 5000,
          status: "Pending",
        }),
      },
      studentRepo: {
        findById: jest.fn().mockResolvedValue({ id: "student-1", fullName: "Ali Ahmed", parentEmail: "parent@example.com" }),
      },
      tenantRepo: { listAll: jest.fn().mockResolvedValue([{ id: "tenant-1" }]) },
      configRepo: { get: jest.fn().mockResolvedValue(config) },
      alertService: {
        resolveRecipient: jest.fn().mockResolvedValue({ email: "parent@example.com", parentId: null, authUid: null, source: "student" }),
        sendAlert: jest.fn().mockResolvedValue({ status: "sent", sent: true }),
      },
    };
    return new PaymentReminderService(
      mocks.plansRepo,
      mocks.feesRepo,
      mocks.studentRepo,
      mocks.tenantRepo,
      mocks.configRepo,
      mocks.alertService
    );
  }

  it("sends a due-soon reminder only for the instalment due within 3 days", async () => {
    const service = setup([JSON.parse(JSON.stringify(planDueSoon))]);
    const result = await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    expect(result.processed).toBe(1);
    expect(result.sent).toBe(1);
    expect(mocks.alertService.sendAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "fee-due",
        dedupeKey: "tenant-1:instalment-due:plan-1:plan-1-inst-1:2026-12-10",
      })
    );
    const html = mocks.alertService.sendAlert.mock.calls[0][0].html as string;
    expect(html).toContain("Rs. 1666");
    expect(html).toContain("2026-12-10");
  });

  it("sends one overdue reminder per overdue instalment and marks it overdue", async () => {
    const overduePlan = JSON.parse(JSON.stringify(planDueSoon));
    overduePlan.instalments[0].dueDate = "2026-12-01";
    const service = setup([overduePlan]);
    const result = await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    expect(result.processed).toBe(1);
    expect(result.sent).toBe(1);
    expect(mocks.plansRepo.update).toHaveBeenCalledWith(
      "plan-1",
      expect.objectContaining({
        instalments: expect.arrayContaining([expect.objectContaining({ id: "plan-1-inst-1", status: "overdue" })]),
      }),
      "tenant-1"
    );
    expect(mocks.alertService.sendAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "tenant-1:instalment-overdue:plan-1:plan-1-inst-1" })
    );
  });

  it("uses a STABLE dedupeKey across runs, so the alert log blocks re-sends", async () => {
    const service = setup([JSON.parse(JSON.stringify(planDueSoon))]);
    await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    const keys = mocks.alertService.sendAlert.mock.calls.map((c: any) => c[0].dedupeKey);
    expect(keys).toEqual([
      "tenant-1:instalment-due:plan-1:plan-1-inst-1:2026-12-10",
      "tenant-1:instalment-due:plan-1:plan-1-inst-1:2026-12-10",
    ]);
  });

  it("skips paid instalments and instalments due far in the future", async () => {
    const plan = JSON.parse(JSON.stringify(planDueSoon));
    plan.instalments[0].status = "paid";
    const service = setup([plan]);
    const result = await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    expect(result.processed).toBe(0);
    expect(mocks.alertService.sendAlert).not.toHaveBeenCalled();
  });

  it("sends nothing when the tenant disabled reminders", async () => {
    const service = setup([JSON.parse(JSON.stringify(planDueSoon))], { remindersEnabled: false });
    const result = await service.sendReminders(new Date("2026-12-08T00:00:00Z"));
    expect(result.processed).toBe(0);
    expect(mocks.alertService.sendAlert).not.toHaveBeenCalled();
  });
});
