// Leave approve/reject — 10 Dec 2026 re-audit #38.
//
// (a) Rejecting/cancelling a leave must revert its auto-assigned substitute
// periods: the old updateStatus only ran the engine on approval, so an
// approved→rejected leave left phantom coverage + debt standing.
// (b) Pending→rejected creates nothing (the engine only runs on approval).
// (c) A revert failure must never block the status change itself.

import { LeaveService } from "@/services/leave.service";

const TENANT = "tenant-leave-38";
const USER = "admin-1";

function buildService(previousStatus: string | null) {
  const leaveRepo = {
    findById: jest.fn().mockResolvedValue(
      previousStatus === null ? null : { id: "leave-1", status: previousStatus }
    ),
    updateStatus: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  } as any;
  const adjustments = {
    autoAssignForLeave: jest.fn().mockResolvedValue({
      leaveId: "leave-1",
      assigned: 2,
      uncovered: [],
      debtAccrued: 0,
      debtRepaid: 0,
    }),
    cancelAssignmentsForLeave: jest.fn().mockResolvedValue(undefined),
  } as any;
  const audit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const service = new LeaveService(leaveRepo, {} as any, audit, adjustments);
  return { service, leaveRepo, adjustments, audit };
}

describe("LeaveService.updateStatus — 10 Dec 2026 re-audit #38", () => {
  test("pending → approved runs auto-assignment and does not cancel", async () => {
    const { service, adjustments } = buildService("pending");
    const result = await service.updateStatus(
      "leave-1",
      { status: "approved" },
      TENANT,
      USER
    );
    expect(adjustments.autoAssignForLeave).toHaveBeenCalledWith("leave-1", TENANT, USER);
    expect(adjustments.cancelAssignmentsForLeave).not.toHaveBeenCalled();
    expect(result?.assigned).toBe(2);
  });

  test("approved → rejected reverts the auto-assigned periods", async () => {
    const { service, leaveRepo, adjustments } = buildService("approved");
    const result = await service.updateStatus(
      "leave-1",
      { status: "rejected" },
      TENANT,
      USER
    );
    expect(leaveRepo.updateStatus).toHaveBeenCalledWith(
      "leave-1",
      { status: "rejected" },
      TENANT
    );
    expect(adjustments.cancelAssignmentsForLeave).toHaveBeenCalledWith("leave-1", TENANT, USER);
    expect(adjustments.autoAssignForLeave).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  test("pending → rejected creates nothing and cancels nothing", async () => {
    const { service, adjustments } = buildService("pending");
    await service.updateStatus("leave-1", { status: "rejected" }, TENANT, USER);
    expect(adjustments.autoAssignForLeave).not.toHaveBeenCalled();
    expect(adjustments.cancelAssignmentsForLeave).not.toHaveBeenCalled();
  });

  test("a revert failure never blocks the status change", async () => {
    const { service, leaveRepo, adjustments } = buildService("approved");
    adjustments.cancelAssignmentsForLeave.mockRejectedValueOnce(new Error("boom"));
    const result = await service.updateStatus(
      "leave-1",
      { status: "rejected" },
      TENANT,
      USER
    );
    expect(leaveRepo.updateStatus).toHaveBeenCalled();
    expect(result).toBeNull();
  });

  test("an unreadable previous status never blocks the status change", async () => {
    const { service, leaveRepo, adjustments } = buildService("approved");
    leaveRepo.findById.mockRejectedValueOnce(new Error("read failed"));
    await service.updateStatus("leave-1", { status: "rejected" }, TENANT, USER);
    expect(leaveRepo.updateStatus).toHaveBeenCalled();
    expect(adjustments.cancelAssignmentsForLeave).not.toHaveBeenCalled();
  });
});
