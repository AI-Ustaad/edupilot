import { FeeReminderService } from "@/services/fee-reminder.service";

// Fee-due alert counting (feature #2): the reminder now routes through
// ParentAlertService, so sent / failed / no-email / duplicate outcomes are
// counted separately and a failed send is never silently swallowed.
describe("FeeReminderService alert outcomes", () => {
  let mockFeesRepo: any;
  let mockStudentRepo: any;
  let mockTenantRepo: any;
  let mockAlertService: any;

  const overdueFee = {
    id: "fee-1",
    studentId: "student-1",
    feeMonth: "December 2026",
    dueDate: "2026-12-01",
    status: "overdue",
    totalAmount: 5000,
    paidAmount: 0,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockFeesRepo = { findWithFilters: jest.fn().mockResolvedValue([overdueFee]) };
    mockStudentRepo = {
      findById: jest.fn().mockResolvedValue({ id: "student-1", fullName: "Ali Ahmed", parentEmail: "parent@example.com" }),
    };
    mockTenantRepo = { listAll: jest.fn().mockResolvedValue([{ id: "tenant-1" }]) };
    mockAlertService = {
      resolveRecipient: jest.fn().mockResolvedValue({
        email: "parent@example.com",
        parentId: null,
        authUid: null,
        source: "student",
      }),
      sendAlert: jest.fn().mockResolvedValue({ status: "sent", sent: true }),
    };
  });

  it("counts a sent reminder and dedupes by fee id", async () => {
    const service = new FeeReminderService(mockFeesRepo, mockStudentRepo, mockTenantRepo, mockAlertService);
    const result = await service.sendReminders();
    expect(result).toEqual({ processed: 1, sent: 1, failed: 0, noEmail: 0 });
    expect(mockAlertService.sendAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "fee-due", dedupeKey: "tenant-1:fee-due:fee-1" })
    );
  });

  it("counts a failed send instead of swallowing it", async () => {
    mockAlertService.sendAlert.mockResolvedValue({ status: "failed", sent: false, error: "bad key" });
    const service = new FeeReminderService(mockFeesRepo, mockStudentRepo, mockTenantRepo, mockAlertService);
    const result = await service.sendReminders();
    expect(result).toEqual({ processed: 1, sent: 0, failed: 1, noEmail: 0 });
  });

  it("counts no-email instead of skipping silently", async () => {
    mockAlertService.resolveRecipient.mockResolvedValue({ email: null, parentId: null, authUid: null, source: "none" });
    mockAlertService.sendAlert.mockResolvedValue({ status: "no-email", sent: false, email: null });
    const service = new FeeReminderService(mockFeesRepo, mockStudentRepo, mockTenantRepo, mockAlertService);
    const result = await service.sendReminders();
    expect(result).toEqual({ processed: 1, sent: 0, failed: 0, noEmail: 1 });
  });

  it("counts a duplicate as processed but not re-sent", async () => {
    mockAlertService.sendAlert.mockResolvedValue({ status: "sent", sent: false, duplicate: true });
    const service = new FeeReminderService(mockFeesRepo, mockStudentRepo, mockTenantRepo, mockAlertService);
    const result = await service.sendReminders();
    expect(result).toEqual({ processed: 1, sent: 0, failed: 0, noEmail: 0 });
  });
});
