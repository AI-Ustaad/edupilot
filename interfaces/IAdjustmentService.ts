import type { AdjustmentAssignment, AdjustmentDebt, AdjustmentRunSummary } from "@/types/adjustment";

export interface IAdjustmentService {
  /** Auto-assign substitutes for an approved leave (all dates in its range). Idempotent per slot. */
  autoAssignForLeave(leaveId: string, tenantId: string, userId?: string): Promise<AdjustmentRunSummary>;
  /** Assignments for one date (YYYY-MM-DD), newest first. */
  getAssignmentsForDate(date: string, tenantId: string): Promise<(AdjustmentAssignment & { id: string })[]>;
  /** All assignments for the tenant, newest first. */
  getAllAssignments(tenantId: string): Promise<(AdjustmentAssignment & { id: string })[]>;
  /** Per-teacher debt ledger, highest remaining first. */
  getDebts(tenantId: string): Promise<(AdjustmentDebt & { id: string })[]>;
  /** Cancel a leave's assignments and reverse the debt they created. */
  cancelAssignmentsForLeave(leaveId: string, tenantId: string, userId?: string): Promise<void>;
}
