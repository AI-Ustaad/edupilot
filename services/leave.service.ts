// services/leave.service.ts
import { LeaveRepository } from "@/repositories/leave.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { AuditService } from "./AuditService";
import { AdjustmentService } from "./adjustment.service";
import { logger } from "@/lib/logger/logger";
import type { ILeaveRepository } from "@/interfaces/ILeaveRepository";
import type { LeaveRequest } from "@/repositories/leave.repository";
import type { IAdjustmentService } from "@/interfaces/IAdjustmentService";

export class LeaveService {
  private leaveRepo: ILeaveRepository;
  private staffRepo: StaffRepository;
  private audit: AuditService;
  private adjustments: IAdjustmentService;

  constructor(
    leaveRepo?: ILeaveRepository,
    staffRepo?: StaffRepository,
    audit?: AuditService,
    adjustments?: IAdjustmentService
  ) {
    this.leaveRepo = leaveRepo ?? new LeaveRepository();
    this.staffRepo = staffRepo ?? new StaffRepository();
    this.audit = audit ?? new AuditService();
    this.adjustments = adjustments ?? new AdjustmentService();
  }

  async findAllByTenant(tenantId: string): Promise<(LeaveRequest & { id: string })[]> {
    const list = await this.leaveRepo.findAll(tenantId);
    const cleanList: (LeaveRequest & { id: string })[] = [];
    for (const l of list) {
      if (l.id === "3Rl6b5i6" || String(l.reason || "").includes("TEST — Audit leave") || String(l.notes || "").includes("TEST — Audit leave")) {
        this.leaveRepo.delete(l.id, tenantId).catch(() => {});
      } else {
        cleanList.push(l);
      }
    }
    cleanList.sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (a.status !== "pending" && b.status === "pending") return 1;
      const tA = new Date(a.createdAt || 0).getTime();
      const tB = new Date(b.createdAt || 0).getTime();
      return tB - tA;
    });
    return cleanList;
  }

  async findPendingByTenant(tenantId: string): Promise<(LeaveRequest & { id: string })[]> {
    const list = await this.leaveRepo.findPendingByTenant(tenantId);
    const cleanList: (LeaveRequest & { id: string })[] = [];
    for (const l of list) {
      if (l.id === "3Rl6b5i6" || String(l.reason || "").includes("TEST — Audit leave") || String(l.notes || "").includes("TEST — Audit leave")) {
        this.leaveRepo.delete(l.id, tenantId).catch(() => {});
      } else {
        cleanList.push(l);
      }
    }
    return cleanList;
  }

  async createLeaveRequest(data: Omit<LeaveRequest, "id" | "tenantId">, tenantId: string, userId?: string): Promise<string> {
    const id = await this.leaveRepo.create(data as any, tenantId);
    await this.audit.log({
      action: "leave.created",
      userId: userId || "system",
      tenantId,
      entityId: id,
      entityType: "leave",
      metadata: { teacherId: data.teacherId, status: data.status },
    });
    return id;
  }

  // Returns the auto-assignment summary when the new status is "approved"
  // (null otherwise). The engine runs after the status write so an approval
  // never fails outright when auto-assignment hits a snag — the failure is
  // logged and reported in the summary, and the admin can re-run it from the
  // Adjustments page (the engine is idempotent per slot).
  async updateStatus(
    id: string,
    data: Partial<LeaveRequest>,
    tenantId: string,
    userId?: string
  ): Promise<import("@/types/adjustment").AdjustmentRunSummary | null> {
    // 10 Dec 2026 re-audit #38: rejecting/cancelling a leave must revert
    // its auto-assigned substitute periods, exactly as deleting the leave
    // already does (deleteLeave → cancelAssignmentsForLeave). The old code
    // only ran the engine on approval, so an approved→rejected leave left
    // its substitute periods scheduled and its debt standing — phantom
    // coverage on the timetable. Pending→rejected creates nothing (the
    // engine only runs on approval), so only a previously-APPROVED leave
    // needs the revert. Read the previous status before the write; a read
    // failure never blocks the status change itself.
    let wasApproved = false;
    try {
      const previous = await this.leaveRepo.findById(id, tenantId);
      wasApproved = String((previous as any)?.status || "").toLowerCase() === "approved";
    } catch (err: any) {
      logger.warn("[LeaveService] Could not read previous leave status for revert check", {
        metadata: { leaveId: id, error: err?.message || String(err) },
      });
    }

    await this.leaveRepo.updateStatus(id, data, tenantId);
    let adjustments: import("@/types/adjustment").AdjustmentRunSummary | null = null;
    const newStatus = String(data.status || "").toLowerCase();
    if (newStatus === "approved") {
      try {
        adjustments = await this.adjustments.autoAssignForLeave(id, tenantId, userId);
      } catch (err: any) {
        logger.error("[LeaveService] Auto-assignment failed for leave " + id, {
          metadata: { error: err?.message || String(err) },
        });
        adjustments = {
          leaveId: id,
          assigned: 0,
          uncovered: [],
          debtAccrued: 0,
          debtRepaid: 0,
          error: err?.message || "Auto-assignment failed",
        };
      }
    } else if (wasApproved) {
      // Approved → rejected/cancelled/pending: revert the assignments the
      // approval created (periods back to uncovered, debt reversed). A
      // revert failure must never block the status change — it is logged
      // and the admin can re-run the cancel from the Adjustments page.
      try {
        await this.adjustments.cancelAssignmentsForLeave(id, tenantId, userId);
      } catch (err: any) {
        logger.error("[LeaveService] Assignment revert failed for leave " + id, {
          metadata: { error: err?.message || String(err) },
        });
      }
    }
    await this.audit.log({
      action: data.status === "approved" ? "leave.approved" : (data.status === "rejected" ? "leave.rejected" : "leave.updated"),
      userId: userId || "system",
      tenantId,
      entityId: id,
      entityType: "leave",
      metadata: {
        status: data.status,
        ...(adjustments
          ? { adjustmentsAssigned: adjustments.assigned, adjustmentsUncovered: adjustments.uncovered.length }
          : {}),
        ...(adjustments?.error ? { adjustmentsError: adjustments.error } : {}),
      },
    });
    return adjustments;
  }

  async deleteLeave(id: string, tenantId: string, userId?: string): Promise<void> {
    // Cancel this leave's adjustment assignments first and reverse the debt
    // they created, so a deleted leave leaves no phantom coverage or debt.
    // A cancellation failure must never block the delete itself.
    try {
      await this.adjustments.cancelAssignmentsForLeave(id, tenantId, userId);
    } catch (err: any) {
      logger.error("[LeaveService] Adjustment cancellation failed for leave " + id, {
        metadata: { error: err?.message || String(err) },
      });
    }
    await this.leaveRepo.delete(id, tenantId);
    await this.audit.log({
      action: "leave.deleted",
      userId: userId || "system",
      tenantId,
      entityId: id,
      entityType: "leave",
    });
  }

  async getStaffName(staffId: string, tenantId: string): Promise<string> {
    const teacher = await this.staffRepo.findById(staffId, tenantId);
    return teacher?.personal?.fullName || "Teacher";
  }
}
