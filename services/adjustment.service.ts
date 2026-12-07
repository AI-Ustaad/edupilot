// Adjustment Periods — auto-assignment service (Dec 2026).
// Orchestration around the pure engine in lib/adjustment/engine.ts:
// loads the leave, the timetable grid, the staff roster, the day's approved
// leaves and the debt ledger, plans the assignments, then writes assignment
// docs + debt-ledger updates + audit + events.
//
// Trigger: LeaveService.updateStatus runs this when a leave becomes
// "approved" (the Leave Requests page approves via PUT /leave/[id]).

import { AdjustmentRepository } from "@/repositories/adjustment.repository";
import { LeaveRepository } from "@/repositories/leave.repository";
import { TimetableRepository } from "@/repositories/timetable.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { AuditService } from "./AuditService";
import { normalizePersonName } from "@/lib/utils/normalization";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import {
  planAdjustments,
  datesInRange,
  weekdayNameForDate,
  normalizeTeacherName,
  MAX_ADJUSTMENTS_PER_DAY,
} from "@/lib/adjustment/engine";
import type { AdjustmentCandidate, AdjustmentSlot } from "@/lib/adjustment/engine";
import type { AdjustmentAssignment, AdjustmentDebt, AdjustmentRunSummary } from "@/types/adjustment";
import type { IAdjustmentRepository } from "@/interfaces/IAdjustmentRepository";
import type { IAdjustmentService } from "@/interfaces/IAdjustmentService";

interface RosterMember {
  id: string;
  name: string;
}

export class AdjustmentService implements IAdjustmentService {
  private audit: AuditService;

  constructor(
    private repo: IAdjustmentRepository = new AdjustmentRepository(),
    private leaveRepo = new LeaveRepository(),
    private timetableRepo = new TimetableRepository(),
    private staffRepo = new StaffRepository()
  ) {
    this.audit = new AuditService();
  }

  /** Current staff roster as {id, canonical name}, excluding deleted / archived staff. */
  private async loadRoster(tenantId: string): Promise<RosterMember[]> {
    try {
      const staff = await this.staffRepo.findAll(tenantId);
      const seen = new Set<string>();
      const out: RosterMember[] = [];
      for (const m of staff || []) {
        const member: any = m as any;
        if (member?.deleted || member?.status === "archived") continue;
        const name = normalizePersonName(
          String(member?.fullName || member?.personal?.fullName || member?.name || "")
        );
        if (!name) continue;
        const key = normalizeTeacherName(name);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ id: String(member.id || member.staffId || ""), name });
      }
      return out;
    } catch {
      return [];
    }
  }

  private async loadDebts(tenantId: string): Promise<Map<string, AdjustmentDebt & { id: string }>> {
    const debts = await this.repo.findAllDebts(tenantId);
    return new Map(debts.map((d) => [d.teacherId, d]));
  }

  private async applyDebtDelta(
    debts: Map<string, AdjustmentDebt & { id: string }>,
    teacherId: string,
    teacherName: string,
    tenantId: string,
    delta: { owed?: number; repaid?: number }
  ): Promise<void> {
    const existing = debts.get(teacherId);
    const owed = Math.max(0, (existing?.owed || 0) + (delta.owed || 0));
    const repaid = Math.max(0, (existing?.repaid || 0) + (delta.repaid || 0));
    const remaining = Math.max(0, owed - repaid);
    const firstOwedAt =
      remaining === 0 ? null : existing?.firstOwedAt || new Date().toISOString();
    const next: Omit<AdjustmentDebt, "id"> = {
      tenantId,
      teacherId,
      teacherName,
      owed,
      repaid,
      remaining,
      firstOwedAt,
    };
    await this.repo.upsertDebt(next, tenantId);
    debts.set(teacherId, { ...next, id: `${tenantId}_${teacherId}` });
  }

  async autoAssignForLeave(
    leaveId: string,
    tenantId: string,
    userId?: string
  ): Promise<AdjustmentRunSummary> {
    const summary: AdjustmentRunSummary = {
      leaveId,
      assigned: 0,
      uncovered: [],
      debtAccrued: 0,
      debtRepaid: 0,
    };
    const leave: any = await this.leaveRepo.findById(leaveId, tenantId);
    if (!leave) return { ...summary, error: "Leave request not found" };
    if (String(leave.status || "").toLowerCase() !== "approved") {
      return { ...summary, error: "Leave is not approved" };
    }
    const absentTeacherId = String(leave.teacherId || "");
    const absentTeacherName = String(leave.teacherName || "") ||
      (absentTeacherId ? await this.staffName(absentTeacherId, tenantId) : "Teacher");
    if (!absentTeacherId) return { ...summary, error: "Leave has no teacher" };

    const dates = datesInRange(String(leave.startDate || ""), String(leave.endDate || ""));
    if (dates.length === 0) return { ...summary, error: "Leave has no valid dates" };

    const [roster, allEntries, allLeaves, allAssignments, debts] = await Promise.all([
      this.loadRoster(tenantId),
      this.timetableRepo.findAll(tenantId),
      this.leaveRepo.findAll(tenantId),
      this.repo.findAssignmentsByTenant(tenantId),
      this.loadDebts(tenantId),
    ]);
    const rosterByName = new Map(roster.map((r) => [normalizeTeacherName(r.name), r]));

    for (const date of dates) {
      const day = weekdayNameForDate(date);
      if (!day) continue; // weekend: no timetable, nothing to cover
      const perDate = await this.assignForDate({
        leaveId,
        date,
        day,
        absentTeacherId,
        absentTeacherName,
        tenantId,
        roster,
        rosterByName,
        allEntries,
        allLeaves,
        allAssignments,
        debts,
      });
      summary.assigned += perDate.assigned;
      summary.uncovered.push(...perDate.uncovered);
      summary.debtAccrued += perDate.debtAccrued;
      summary.debtRepaid += perDate.debtRepaid;
    }

    await this.audit.log({
      action: "adjustment.assigned",
      userId: userId || "system",
      tenantId,
      entityId: leaveId,
      entityType: "adjustment",
      metadata: {
        teacherId: absentTeacherId,
        assigned: summary.assigned,
        uncovered: summary.uncovered.length,
        debtAccrued: summary.debtAccrued,
        debtRepaid: summary.debtRepaid,
      },
    });
    await eventBus.publish(
      EVENTS.ADJUSTMENT_CREATED,
      { tenantId, leaveId, teacherId: absentTeacherId, assigned: summary.assigned, uncovered: summary.uncovered.length },
      tenantId
    );

    return summary;
  }

  /**
   * Re-run the auto-assignment for one leave AND return the fresh data for
   * the caller's date, so the Adjustments page can show the new assignments
   * and the updated debt ledger in the same tick as the success toast
   * (no reload, no waiting on a background refetch). Without a date it
   * behaves exactly like autoAssignForLeave (the leave-approval path).
   */
  async runForLeave(
    leaveId: string,
    tenantId: string,
    userId?: string,
    date?: string
  ): Promise<AdjustmentRunSummary> {
    const summary = await this.autoAssignForLeave(leaveId, tenantId, userId);
    if (summary.error || !date) return summary;
    const [assignments, debts] = await Promise.all([
      this.getAssignmentsForDate(date, tenantId),
      this.getDebts(tenantId),
    ]);
    return { ...summary, date, assignments, debts };
  }

  private async staffName(staffId: string, tenantId: string): Promise<string> {
    try {
      const teacher: any = await this.staffRepo.findById(staffId, tenantId);
      return teacher?.personal?.fullName || teacher?.fullName || "Teacher";
    } catch {
      return "Teacher";
    }
  }

  private async assignForDate(args: {
    leaveId: string;
    date: string;
    day: string;
    absentTeacherId: string;
    absentTeacherName: string;
    tenantId: string;
    roster: RosterMember[];
    rosterByName: Map<string, RosterMember>;
    allEntries: any[];
    allLeaves: any[];
    allAssignments: (AdjustmentAssignment & { id: string })[];
    debts: Map<string, AdjustmentDebt & { id: string }>;
  }): Promise<{ assigned: number; uncovered: AdjustmentRunSummary["uncovered"]; debtAccrued: number; debtRepaid: number }> {
    const { leaveId, date, day, absentTeacherId, absentTeacherName, tenantId } = args;
    const out = { assigned: 0, uncovered: [] as AdjustmentRunSummary["uncovered"], debtAccrued: 0, debtRepaid: 0 };

    // The absent teacher's teaching periods that day (break period is
    // staffed by "Duty Staff", never the teacher, so it never matches).
    const absentKey = normalizeTeacherName(absentTeacherName);
    const slots: AdjustmentSlot[] = (args.allEntries || [])
      .filter((e: any) => (e.day || "").trim().toLowerCase() === day.toLowerCase())
      .filter((e: any) => normalizeTeacherName(e.teacher) === absentKey)
      .filter((e: any) => String(e.period) !== "4")
      .map((e: any) => ({
        date,
        day,
        period: String(e.period),
        classGrade: String(e.classGrade || e.class || ""),
        section: String(e.section || "A"),
        subject: String(e.subject || ""),
      }))
      .sort((a, b) => Number(a.period) - Number(b.period));
    if (slots.length === 0) return out;

    // Assignments already on file for this date (all leaves): they occupy
    // class slots and count toward each substitute's daily total.
    const daysAssignments = args.allAssignments.filter(
      (a) => a.date === date && a.status !== "cancelled"
    );
    const existingForLeave = daysAssignments.filter((a) => a.leaveId === leaveId);
    const slotKey = (s: { period: string; classGrade: string; section: string }) =>
      `${s.period}|${s.classGrade}|${s.section}`;
    const coveredKeys = new Set(existingForLeave.map((a) => slotKey(a)));
    // Slots already recorded as uncovered get re-planned on a re-run.
    const uncoveredDocs = new Map(
      existingForLeave
        .filter((a) => a.status === "uncovered")
        .map((a) => [slotKey(a), a])
    );
    // Slots already covered by this leave, plus uncovered docs to re-plan.
    const slotsToPlan = slots.filter(
      (s) => !coveredKeys.has(slotKey(s)) || uncoveredDocs.has(slotKey(s))
    );
    if (slotsToPlan.length === 0) return out;

    // Who else is absent that day (approved leaves overlapping the date)?
    const absentIds = new Set<string>();
    for (const l of args.allLeaves || []) {
      if (String(l.status || "").toLowerCase() !== "approved") continue;
      if (!l.startDate || !l.endDate) continue;
      if (String(l.startDate) <= date && date <= String(l.endDate)) {
        absentIds.add(String(l.teacherId || ""));
      }
    }

    // Each teacher's own classes that day, for the free-period check.
    const ownSlots = new Map<string, Set<string>>();
    for (const e of args.allEntries || []) {
      if ((e.day || "").trim().toLowerCase() !== day.toLowerCase()) continue;
      if (String(e.period) === "4") continue;
      const member = args.rosterByName.get(normalizeTeacherName(e.teacher));
      if (!member) continue;
      const key = `${day}|${String(e.period)}`;
      if (!ownSlots.has(member.id)) ownSlots.set(member.id, new Set());
      ownSlots.get(member.id)!.add(key);
    }

    // Adjustments already assigned today per teacher (cap accounting).
    const assignedToday = new Map<string, number>();
    for (const a of daysAssignments) {
      if (a.status !== "scheduled" || !a.substituteTeacherId) continue;
      assignedToday.set(a.substituteTeacherId, (assignedToday.get(a.substituteTeacherId) || 0) + 1);
    }

    const candidates: AdjustmentCandidate[] = args.roster
      .filter((r) => r.id !== absentTeacherId)
      .filter((r) => !absentIds.has(r.id))
      .map((r) => {
        const debt = args.debts.get(r.id);
        const freePeriods = new Set<string>();
        for (let p = 1; p <= 8; p++) {
          if (p === 4) continue;
          const key = `${day}|${p}`;
          if (!ownSlots.get(r.id)?.has(key)) freePeriods.add(key);
        }
        return {
          teacherId: r.id,
          teacherName: r.name,
          debtRemaining: debt?.remaining || 0,
          firstOwedAt: debt?.firstOwedAt || null,
          freePeriods,
          assignedToday: assignedToday.get(r.id) || 0,
        };
      });

    const plan = planAdjustments(slotsToPlan, candidates, { maxPerDay: MAX_ADJUSTMENTS_PER_DAY });

    for (const a of plan.assignments) {
      const previous = uncoveredDocs.get(slotKey(a.slot));
      const doc: Omit<AdjustmentAssignment, "id" | "createdAt"> = {
        tenantId,
        date,
        day,
        period: a.slot.period,
        classGrade: a.slot.classGrade,
        section: a.slot.section,
        subject: a.slot.subject,
        absentTeacherId,
        absentTeacherName,
        substituteTeacherId: a.substituteTeacherId,
        substituteTeacherName: a.substituteTeacherName,
        leaveId,
        repaysDebt: a.repaysDebt,
        status: "scheduled",
      };
      if (previous) {
        await this.repo.updateAssignment(previous.id, doc, tenantId);
      } else {
        await this.repo.createAssignment(doc, tenantId);
      }
      out.assigned += 1;
      // The absent teacher owes one period per covered slot.
      await this.applyDebtDelta(args.debts, absentTeacherId, absentTeacherName, tenantId, { owed: 1 });
      out.debtAccrued += 1;
      if (a.repaysDebt) {
        await this.applyDebtDelta(
          args.debts,
          a.substituteTeacherId,
          a.substituteTeacherName,
          tenantId,
          { repaid: 1 }
        );
        out.debtRepaid += 1;
      }
      args.allAssignments.push({ ...doc, id: previous?.id || "new" });
    }

    for (const s of plan.uncovered) {
      const previous = uncoveredDocs.get(slotKey(s));
      if (previous) continue; // already recorded as uncovered
      await this.repo.createAssignment(
        {
          tenantId,
          date,
          day,
          period: s.period,
          classGrade: s.classGrade,
          section: s.section,
          subject: s.subject,
          absentTeacherId,
          absentTeacherName,
          substituteTeacherId: "",
          substituteTeacherName: "",
          leaveId,
          repaysDebt: false,
          status: "uncovered",
        },
        tenantId
      );
      out.uncovered.push({
        date: s.date,
        day: s.day,
        period: s.period,
        classGrade: s.classGrade,
        section: s.section,
        subject: s.subject,
      });
    }
    // Uncovered slots that were already on file stay uncovered; report them too.
    for (const s of slotsToPlan) {
      const previous = uncoveredDocs.get(slotKey(s));
      const filled = plan.assignments.some((a) => slotKey(a.slot) === slotKey(s));
      if (previous && !filled) {
        out.uncovered.push({
          date: s.date,
          day: s.day,
          period: s.period,
          classGrade: s.classGrade,
          section: s.section,
          subject: s.subject,
        });
      }
    }

    return out;
  }

  async getAssignmentsForDate(
    date: string,
    tenantId: string
  ): Promise<(AdjustmentAssignment & { id: string })[]> {
    const all = await this.repo.findAssignmentsByTenant(tenantId);
    return all
      .filter((a) => a.date === date)
      .sort((a, b) => Number(a.period) - Number(b.period) || String(a.classGrade).localeCompare(String(b.classGrade)));
  }

  async getAllAssignments(tenantId: string): Promise<(AdjustmentAssignment & { id: string })[]> {
    const all = await this.repo.findAssignmentsByTenant(tenantId);
    return all.sort((a, b) =>
      String(b.date).localeCompare(String(a.date)) || Number(a.period) - Number(b.period)
    );
  }

  async getDebts(tenantId: string): Promise<(AdjustmentDebt & { id: string })[]> {
    const debts = await this.repo.findAllDebts(tenantId);
    return debts
      .filter((d) => d.owed > 0 || d.repaid > 0)
      .sort((a, b) => (b.remaining || 0) - (a.remaining || 0) || String(a.teacherName).localeCompare(String(b.teacherName)));
  }

  async cancelAssignmentsForLeave(leaveId: string, tenantId: string, userId?: string): Promise<void> {
    const all = await this.repo.findAssignmentsByTenant(tenantId);
    const debts = await this.loadDebts(tenantId);
    const mine = all.filter((a) => a.leaveId === leaveId && a.status !== "cancelled");
    for (const a of mine) {
      await this.repo.updateAssignment(a.id, { status: "cancelled" }, tenantId);
      if (a.status === "scheduled") {
        // Reverse the debt this assignment created.
        await this.applyDebtDelta(debts, a.absentTeacherId, a.absentTeacherName, tenantId, { owed: -1 });
        if (a.repaysDebt && a.substituteTeacherId) {
          await this.applyDebtDelta(debts, a.substituteTeacherId, a.substituteTeacherName, tenantId, { repaid: -1 });
        }
      }
    }
    await this.audit.log({
      action: "adjustment.cancelled",
      userId: userId || "system",
      tenantId,
      entityId: leaveId,
      entityType: "adjustment",
      metadata: { cancelled: mine.length },
    });
    await eventBus.publish(
      EVENTS.ADJUSTMENT_CANCELLED,
      { tenantId, leaveId, cancelled: mine.length },
      tenantId
    );
  }
}
