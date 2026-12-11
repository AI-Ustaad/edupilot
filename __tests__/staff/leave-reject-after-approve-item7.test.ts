/**
 * Item 7 / #38 (11 Dec 2026 live check) — approved leaves showed only
 * Delete, no Reject, so the substitute-period revert on rejection
 * (LeaveService.updateStatus approved→rejected →
 * AdjustmentService.cancelAssignmentsForLeave: periods cancelled,
 * adjustment debt reversed) could not be exercised from the UI.
 * Delete-revert worked; reject-after-approve was unreachable.
 *
 * The leave-requests page now shows a Reject action on approved
 * leaves, behind a confirmation that states the revert, wired to
 * the same PUT /leave/:id { status: "rejected" } the pending Reject
 * already used.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { LeaveService } from "@/services/leave.service";

const TENANT = "tenant-leave-item7";
const USER = "admin-1";

describe("service: reject after approve reverts substitute periods", () => {
  it("approved → rejected writes the status and cancels the assignments (debt cleared by the adjustment service)", async () => {
    const leaveRepo = {
      findById: jest.fn().mockResolvedValue({ id: "leave-1", status: "approved" }),
      updateStatus: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    } as any;
    const adjustments = {
      autoAssignForLeave: jest.fn(),
      cancelAssignmentsForLeave: jest.fn().mockResolvedValue(undefined),
    } as any;
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as any;
    const service = new LeaveService(leaveRepo, {} as any, audit, adjustments);

    await service.updateStatus("leave-1", { status: "rejected" }, TENANT, USER);

    expect(leaveRepo.updateStatus).toHaveBeenCalledWith(
      "leave-1",
      { status: "rejected" },
      TENANT
    );
    expect(adjustments.cancelAssignmentsForLeave).toHaveBeenCalledWith(
      "leave-1",
      TENANT,
      USER
    );
    expect(adjustments.autoAssignForLeave).not.toHaveBeenCalled();
    // The record is kept as Rejected, not deleted.
    expect(leaveRepo.delete).not.toHaveBeenCalled();
  });
});

describe("UI: Reject action on approved leaves", () => {
  const page = readFileSync(
    join(process.cwd(), "app/(protected)/leave-requests/page.tsx"),
    "utf8"
  );

  it("shows Reject for approved leaves, not only pending", () => {
    expect(page).toContain('leaveStatus === "approved"');
    expect(page).toContain("setLeaveToReject");
    expect(page).toContain("Reject this approved leave (reverts substitute periods)");
  });

  it("requires confirmation stating the revert before rejecting", () => {
    expect(page).toContain('title="Reject Approved Leave?"');
    expect(page).toContain("cancel the substitute periods auto-assigned for it");
    expect(page).toContain("clear the adjustment debt");
    expect(page).toContain('confirmLabel="Reject Leave"');
  });

  it("wires the confirmation to the existing status endpoint as a rejection of an approved leave", () => {
    expect(page).toContain(
      '{ id: leaveToReject.id, status: "rejected", wasApproved: true }'
    );
    expect(page).toContain("apiClient.put(`/leave/${id}`, { status })");
    expect(page).toContain(
      "substitute periods reverted and adjustment debt cleared"
    );
  });
});
