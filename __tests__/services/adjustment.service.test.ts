// Adjustment Periods — service tests (Dec 2026).
// The pure planning rules are covered in __tests__/lib/adjustment/engine.test.ts;
// these tests cover the orchestration: approval triggers the engine, the debt
// ledger moves, re-runs are idempotent, uncovered slots accrue no debt, and
// cancelling a leave reverses the debt.

import { AdjustmentService } from "@/services/adjustment.service";
import { EVENTS } from "@/lib/events/event-types";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const mockPublish = (require("@/lib/events") as any).eventBus.publish as jest.Mock;

const TENANT = "tenant-test";

function entry(day: string, period: string, teacher: string, classGrade = "Class 1", section = "A") {
  return { day, period, subject: "English", classGrade, class: classGrade, section, teacher };
}

function roster() {
  return [
    { id: "ghaz", fullName: "Ghazandar Ali" },
    { id: "fahad", fullName: "Fahad Siddiqui" },
    { id: "hamza", fullName: "Hamza Nawaz" },
    { id: "hassan", fullName: "Hassan Hussain" },
  ];
}

function mondayEntries() {
  return [
    entry("Monday", "1", "Ghazandar Ali"),
    entry("Monday", "2", "Ghazandar Ali"),
    entry("Monday", "3", "Ghazandar Ali"),
    entry("Monday", "5", "Ghazandar Ali"),
    entry("Monday", "6", "Ghazandar Ali"),
    entry("Monday", "1", "Fahad Siddiqui", "Class 1", "B"),
  ];
}

function approvedLeave(overrides: Record<string, unknown> = {}) {
  return {
    id: "leave-1",
    teacherId: "ghaz",
    teacherName: "Ghazandar Ali",
    status: "approved",
    startDate: "2026-12-07",
    endDate: "2026-12-07",
    ...overrides,
  };
}

function fahadDebt() {
  return {
    id: `${TENANT}_fahad`,
    tenantId: TENANT,
    teacherId: "fahad",
    teacherName: "Fahad Siddiqui",
    owed: 3,
    repaid: 0,
    remaining: 3,
    firstOwedAt: "2026-12-01T00:00:00Z",
  };
}

describe("AdjustmentService.autoAssignForLeave", () => {
  let mockRepo: any;
  let mockLeaveRepo: any;
  let mockTimetableRepo: any;
  let mockStaffRepo: any;
  let service: AdjustmentService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRepo = {
      createAssignment: jest.fn().mockResolvedValue("asg-1"),
      updateAssignment: jest.fn().mockResolvedValue(undefined),
      findAssignmentsByTenant: jest.fn().mockResolvedValue([]),
      findDebtByTeacher: jest.fn(),
      findAllDebts: jest.fn().mockResolvedValue([fahadDebt()]),
      upsertDebt: jest.fn().mockResolvedValue(undefined),
    };
    mockLeaveRepo = {
      findById: jest.fn().mockResolvedValue(approvedLeave()),
      findAll: jest.fn().mockResolvedValue([approvedLeave()]),
    };
    mockTimetableRepo = { findAll: jest.fn().mockResolvedValue(mondayEntries()) };
    mockStaffRepo = { findAll: jest.fn().mockResolvedValue(roster()), findById: jest.fn() };
    service = new AdjustmentService(mockRepo, mockLeaveRepo, mockTimetableRepo, mockStaffRepo);
  });

  test("assigns all 5 periods, accrues the absent teacher's debt and repays the debtor", async () => {
    const summary = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");

    expect(summary.assigned).toBe(5);
    expect(summary.uncovered).toEqual([]);
    expect(summary.debtAccrued).toBe(5);
    expect(summary.debtRepaid).toBe(3);
    expect(mockRepo.createAssignment).toHaveBeenCalledTimes(5);

    // Fahad covers periods 2, 5 and 6 (period 1 he teaches his own class),
    // repaying all 3 periods he owed.
    const created = mockRepo.createAssignment.mock.calls.map((c: any[]) => c[0]);
    const fahadCovered = created.filter((a: any) => a.substituteTeacherId === "fahad");
    expect(fahadCovered).toHaveLength(3);
    expect(fahadCovered.every((a: any) => a.repaysDebt)).toBe(true);
    expect(created.filter((a: any) => a.substituteTeacherId === "hamza")).toHaveLength(1);
    expect(created.filter((a: any) => a.substituteTeacherId === "hassan")).toHaveLength(1);
    expect(created.every((a: any) => a.absentTeacherId === "ghaz" && a.date === "2026-12-07")).toBe(true);

    // Debt ledger: Ghazandar owes 5; Fahad repaid 3 and now owes nothing.
    const lastDebtFor = (teacherId: string) =>
      mockRepo.upsertDebt.mock.calls
        .map((c: any[]) => c[0])
        .filter((d: any) => d.teacherId === teacherId)
        .pop();
    expect(lastDebtFor("ghaz")).toMatchObject({ owed: 5, repaid: 0, remaining: 5 });
    expect(lastDebtFor("fahad")).toMatchObject({ owed: 3, repaid: 3, remaining: 0, firstOwedAt: null });
    expect(mockPublish).toHaveBeenCalledWith(
      EVENTS.ADJUSTMENT_CREATED,
      expect.objectContaining({ leaveId: "leave-1", assigned: 5 }),
      TENANT
    );
  });

  test("a second run for the same leave assigns nothing and moves no debt", async () => {
    const first = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");
    expect(first.assigned).toBe(5);

    const createdDocs = mockRepo.createAssignment.mock.calls.map((c: any[], i: number) => ({
      id: `asg-${i}`,
      ...c[0],
    }));
    mockRepo.findAssignmentsByTenant.mockResolvedValue(createdDocs);
    jest.clearAllMocks();

    const second = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");
    expect(second.assigned).toBe(0);
    expect(second.uncovered).toEqual([]);
    expect(mockRepo.createAssignment).not.toHaveBeenCalled();
    expect(mockRepo.upsertDebt).not.toHaveBeenCalled();
  });

  test("records uncovered slots and accrues no debt when nobody is free", async () => {
    // Only the absent teacher exists; every other teacher is on leave too.
    mockStaffRepo.findAll.mockResolvedValue([{ id: "ghaz", fullName: "Ghazandar Ali" }]);
    mockLeaveRepo.findAll.mockResolvedValue([
      approvedLeave(),
      approvedLeave({ id: "leave-2", teacherId: "fahad", teacherName: "Fahad Siddiqui" }),
    ]);

    const summary = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");
    expect(summary.assigned).toBe(0);
    expect(summary.uncovered).toHaveLength(5);
    expect(summary.debtAccrued).toBe(0);
    expect(mockRepo.createAssignment).toHaveBeenCalledTimes(5);
    expect(
      mockRepo.createAssignment.mock.calls.every((c: any[]) => c[0].status === "uncovered")
    ).toBe(true);
    expect(mockRepo.upsertDebt).not.toHaveBeenCalled();
  });

  test("a weekend leave assigns nothing", async () => {
    mockLeaveRepo.findById.mockResolvedValue(
      approvedLeave({ startDate: "2026-12-05", endDate: "2026-12-06" })
    );
    mockLeaveRepo.findAll.mockResolvedValue([
      approvedLeave({ startDate: "2026-12-05", endDate: "2026-12-06" }),
    ]);
    const summary = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");
    expect(summary.assigned).toBe(0);
    expect(summary.uncovered).toEqual([]);
    expect(mockRepo.createAssignment).not.toHaveBeenCalled();
  });

  test("a non-approved leave is a no-op", async () => {
    mockLeaveRepo.findById.mockResolvedValue(approvedLeave({ status: "pending" }));
    const summary = await service.autoAssignForLeave("leave-1", TENANT, "admin-1");
    expect(summary.error).toMatch(/not approved/);
    expect(mockRepo.createAssignment).not.toHaveBeenCalled();
  });
});

describe("AdjustmentService.cancelAssignmentsForLeave", () => {
  test("cancels the leave's assignments and reverses the debt they created", async () => {
    const mockRepo: any = {
      createAssignment: jest.fn(),
      updateAssignment: jest.fn().mockResolvedValue(undefined),
      findAssignmentsByTenant: jest.fn().mockResolvedValue([
        {
          id: "a1", leaveId: "leave-1", status: "scheduled",
          absentTeacherId: "ghaz", absentTeacherName: "Ghazandar Ali",
          substituteTeacherId: "hamza", substituteTeacherName: "Hamza Nawaz",
          repaysDebt: false, date: "2026-12-07",
        },
        {
          id: "a2", leaveId: "leave-1", status: "scheduled",
          absentTeacherId: "ghaz", absentTeacherName: "Ghazandar Ali",
          substituteTeacherId: "fahad", substituteTeacherName: "Fahad Siddiqui",
          repaysDebt: true, date: "2026-12-07",
        },
        {
          id: "a3", leaveId: "leave-1", status: "uncovered",
          absentTeacherId: "ghaz", absentTeacherName: "Ghazandar Ali",
          substituteTeacherId: "", substituteTeacherName: "",
          repaysDebt: false, date: "2026-12-07",
        },
      ]),
      findAllDebts: jest.fn().mockResolvedValue([
        { id: `${TENANT}_ghaz`, tenantId: TENANT, teacherId: "ghaz", teacherName: "Ghazandar Ali", owed: 2, repaid: 0, remaining: 2, firstOwedAt: "2026-12-07T00:00:00Z" },
        { ...fahadDebt(), owed: 3, repaid: 1, remaining: 2 },
      ]),
      upsertDebt: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AdjustmentService(mockRepo, {} as any, {} as any, {} as any);
    await service.cancelAssignmentsForLeave("leave-1", TENANT, "admin-1");

    expect(mockRepo.updateAssignment).toHaveBeenCalledTimes(3);
    expect(mockRepo.updateAssignment).toHaveBeenCalledWith("a1", { status: "cancelled" }, TENANT);
    const lastDebtFor = (teacherId: string) =>
      mockRepo.upsertDebt.mock.calls.map((c: any[]) => c[0]).filter((d: any) => d.teacherId === teacherId).pop();
    // Ghazandar's 2 covered periods are taken back; Fahad's 1 repayment is returned.
    expect(lastDebtFor("ghaz")).toMatchObject({ owed: 0, repaid: 0, remaining: 0 });
    expect(lastDebtFor("fahad")).toMatchObject({ owed: 3, repaid: 0, remaining: 3 });
  });
});

describe("AdjustmentService.getDebts", () => {
  test("returns only teachers with a debt history, highest remaining first", async () => {
    const mockRepo: any = {
      findAllDebts: jest.fn().mockResolvedValue([
        { id: "d1", teacherId: "a", teacherName: "A", owed: 2, repaid: 2, remaining: 0 },
        { id: "d2", teacherId: "b", teacherName: "B", owed: 5, repaid: 1, remaining: 4 },
        { id: "d3", teacherId: "c", teacherName: "C", owed: 0, repaid: 0, remaining: 0 },
      ]),
    };
    const service = new AdjustmentService(mockRepo, {} as any, {} as any, {} as any);
    const debts = await service.getDebts(TENANT);
    expect(debts.map((d) => d.teacherId)).toEqual(["b", "a"]);
  });
});

describe("AdjustmentService.runForLeave", () => {
  let mockRepo: any;
  let mockLeaveRepo: any;
  let mockTimetableRepo: any;
  let mockStaffRepo: any;
  let service: AdjustmentService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRepo = {
      createAssignment: jest.fn().mockResolvedValue("asg-1"),
      updateAssignment: jest.fn().mockResolvedValue(undefined),
      findAssignmentsByTenant: jest.fn().mockResolvedValue([]),
      findDebtByTeacher: jest.fn(),
      findAllDebts: jest.fn().mockResolvedValue([fahadDebt()]),
      upsertDebt: jest.fn().mockResolvedValue(undefined),
    };
    mockLeaveRepo = {
      findById: jest.fn().mockResolvedValue(approvedLeave()),
      findAll: jest.fn().mockResolvedValue([approvedLeave()]),
    };
    mockTimetableRepo = { findAll: jest.fn().mockResolvedValue(mondayEntries()) };
    mockStaffRepo = { findAll: jest.fn().mockResolvedValue(roster()), findById: jest.fn() };
    service = new AdjustmentService(mockRepo, mockLeaveRepo, mockTimetableRepo, mockStaffRepo);
  });

  test("returns the fresh assignments and debt ledger for the requested date", async () => {
    // The engine loads an empty assignment list; the post-run read sees
    // the 5 assignments the engine just created.
    let assignmentCalls = 0;
    mockRepo.findAssignmentsByTenant.mockImplementation(() => {
      assignmentCalls++;
      if (assignmentCalls === 1) return Promise.resolve([]);
      const createdDocs = mockRepo.createAssignment.mock.calls.map((c: any[], i: number) => ({
        id: `asg-${i}`,
        ...c[0],
      }));
      return Promise.resolve(createdDocs);
    });
    // The engine loads Fahad's old debt; the post-run read sees the
    // updated ledger (Fahad repaid 3, Ghazandar owes 5).
    let debtCalls = 0;
    mockRepo.findAllDebts.mockImplementation(() => {
      debtCalls++;
      if (debtCalls === 1) return Promise.resolve([fahadDebt()]);
      return Promise.resolve([
        { ...fahadDebt(), repaid: 3, remaining: 0, firstOwedAt: null },
        {
          id: `${TENANT}_ghaz`, tenantId: TENANT, teacherId: "ghaz",
          teacherName: "Ghazandar Ali", owed: 5, repaid: 0, remaining: 5,
          firstOwedAt: "2026-12-07T00:00:00Z",
        },
      ]);
    });

    const result = await service.runForLeave("leave-1", TENANT, "admin-1", "2026-12-07");

    expect(result.assigned).toBe(5);
    expect(result.date).toBe("2026-12-07");
    expect(result.assignments).toHaveLength(5);
    expect(
      result.assignments!.every((a) => a.date === "2026-12-07" && a.absentTeacherId === "ghaz")
    ).toBe(true);
    expect(result.debts!.map((d) => d.teacherId)).toEqual(["ghaz", "fahad"]);
    expect(result.debts!.find((d) => d.teacherId === "ghaz")).toMatchObject({
      owed: 5, repaid: 0, remaining: 5,
    });
    expect(result.debts!.find((d) => d.teacherId === "fahad")).toMatchObject({
      owed: 3, repaid: 3, remaining: 0,
    });
  });

  test("without a date it returns the plain summary (leave-approval path)", async () => {
    const result = await service.runForLeave("leave-1", TENANT, "admin-1");
    expect(result.assigned).toBe(5);
    expect(result.date).toBeUndefined();
    expect(result.assignments).toBeUndefined();
    expect(result.debts).toBeUndefined();
  });

  test("a failed run returns the error and no fresh data", async () => {
    mockLeaveRepo.findById.mockResolvedValue(approvedLeave({ status: "pending" }));
    const result = await service.runForLeave("leave-1", TENANT, "admin-1", "2026-12-07");
    expect(result.error).toMatch(/not approved/);
    expect(result.assignments).toBeUndefined();
    expect(result.debts).toBeUndefined();
  });
});
