// services/instalment.service.ts
// Instalment plans (feature #3): split one fee's outstanding amount into
// 2–12 monthly instalments. The plan lives in `instalment_plans` with the
// instalments embedded; paying one instalment updates the fee record the
// same way Collect Fee does (see online-payment.service.ts).
//
// Maths rule: whole PKR only, no rounding loss — base = floor(total/n),
// the remainder goes on the LAST instalment, so the instalments always
// sum exactly to the fee's outstanding amount.

import { InstalmentPlanRepository } from "@/repositories/instalment-plan.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import type {
  Instalment,
  InstalmentPlanDocument,
} from "@/documents/PaymentTransactionDocument";

export const MIN_INSTALMENTS = 2;
export const MAX_INSTALMENTS = 12;

/** Split `total` whole PKR into `count` instalments; last one takes the remainder. */
export function splitAmount(total: number, count: number): number[] {
  if (!Number.isInteger(total) || total <= 0) throw new Error("Total amount must be a positive whole number of PKR");
  if (!Number.isInteger(count) || count < MIN_INSTALMENTS || count > MAX_INSTALMENTS) {
    throw new Error(`Instalment count must be between ${MIN_INSTALMENTS} and ${MAX_INSTALMENTS}`);
  }
  const base = Math.floor(total / count);
  if (base <= 0) throw new Error("Amount is too small to split into that many instalments");
  const amounts = Array.from({ length: count }, () => base);
  amounts[count - 1] += total - base * count;
  return amounts;
}

/** Add `months` calendar months to a YYYY-MM-DD date (UTC, clamps day overflow). */
export function addMonths(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(d, lastDay));
  return date.toISOString().slice(0, 10);
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export interface CreatePlanInput {
  tenantId: string;
  feeId: string;
  instalmentCount: number;
  /** First instalment due date, YYYY-MM-DD. */
  firstDueDate: string;
  createdBy?: string | null;
}

export class InstalmentService {
  private plansRepo: InstalmentPlanRepository;
  private feesRepo: FeesRepository;

  constructor(plansRepo?: InstalmentPlanRepository, feesRepo?: FeesRepository) {
    this.plansRepo = plansRepo ?? new InstalmentPlanRepository();
    this.feesRepo = feesRepo ?? new FeesRepository();
  }

  async createPlan(input: CreatePlanInput): Promise<InstalmentPlanDocument & { id: string }> {
    const fee = (await this.feesRepo.findById(input.feeId, input.tenantId)) as any;
    if (!fee) throw new Error("Fee record not found");
    if (String(fee.status || "").toLowerCase() === "paid") {
      throw new Error("This fee is already paid — it cannot be split into instalments");
    }
    const due = Number(fee.amountDue);
    const total = Number.isFinite(due) && due > 0
      ? due
      : Math.max(0, Number(fee.amount ?? 0) - Number(fee.amountPaid ?? 0));
    if (total <= 0) throw new Error("This fee has no outstanding balance to split");

    const existing = await this.plansRepo.findActiveByFeeId(input.feeId, input.tenantId);
    if (existing) throw new Error("An active instalment plan already exists for this fee");

    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.firstDueDate)) {
      throw new Error("firstDueDate must be YYYY-MM-DD");
    }
    const amounts = splitAmount(total, input.instalmentCount);
    const planId = `plan_${input.feeId}_${Date.now().toString(36)}`;
    const instalments: Instalment[] = amounts.map((amount, i) => ({
      id: `${planId}-inst-${i + 1}`,
      number: i + 1,
      amount,
      dueDate: addMonths(input.firstDueDate, i),
      status: "due",
    }));
    const doc: InstalmentPlanDocument = {
      id: planId,
      tenantId: input.tenantId,
      feeId: input.feeId,
      studentId: fee.studentId,
      studentName: fee.studentName,
      feeMonth: fee.feeMonth,
      totalAmount: total,
      paidAmount: 0,
      instalmentCount: input.instalmentCount,
      instalments,
      status: "active",
      createdBy: input.createdBy ?? null,
    };
    await this.plansRepo.setWithId(planId, doc, input.tenantId);
    const created = await this.plansRepo.findById(planId, input.tenantId);
    if (!created) throw new Error("Instalment plan not found after create");
    return created as InstalmentPlanDocument & { id: string };
  }

  async getPlanForFee(
    tenantId: string,
    feeId: string
  ): Promise<(InstalmentPlanDocument & { id: string }) | null> {
    return this.plansRepo.findActiveByFeeId(feeId, tenantId);
  }

  async listPlans(
    tenantId: string,
    filters?: { feeId?: string; studentId?: string; status?: string }
  ): Promise<(InstalmentPlanDocument & { id: string })[]> {
    return this.plansRepo.listByTenant(tenantId, filters);
  }

  async cancelPlan(tenantId: string, planId: string): Promise<void> {
    const plan = await this.plansRepo.findById(planId, tenantId);
    if (!plan) throw new Error("Instalment plan not found");
    if (plan.status !== "active") throw new Error("Only an active plan can be cancelled");
    if ((plan.paidAmount ?? 0) > 0) {
      throw new Error("This plan already has paid instalments — it cannot be cancelled");
    }
    await this.plansRepo.update(
      planId,
      { status: "cancelled", instalments: plan.instalments.map((i) => ({ ...i, status: "cancelled" as const })) },
      tenantId
    );
  }

  /** Per-tenant overdue sweep used by the reminder job. */
  async markOverdueForTenant(tenantId: string, now: Date = new Date()): Promise<number> {
    const today = todayIso(now);
    const plans = await this.plansRepo.listActiveByTenant(tenantId);
    let changed = 0;
    for (const plan of plans) {
      let dirty = false;
      const instalments = plan.instalments.map((inst) => {
        if (inst.status === "due" && inst.dueDate < today) {
          dirty = true;
          return { ...inst, status: "overdue" as const };
        }
        return inst;
      });
      if (dirty) {
        await this.plansRepo.update(plan.id!, { instalments }, tenantId);
        changed++;
      }
    }
    return changed;
  }

  /** Apply a verified payment to one instalment (called by OnlinePaymentService only). */
  async applyInstalmentPayment(
    tenantId: string,
    planId: string,
    instalmentId: string,
    transactionId: string,
    receiptNumber: string,
    paidAt: string
  ): Promise<InstalmentPlanDocument & { id: string }> {
    const plan = await this.plansRepo.findById(planId, tenantId);
    if (!plan) throw new Error("Instalment plan not found");
    const instalments = plan.instalments.map((inst) =>
      inst.id === instalmentId
        ? { ...inst, status: "paid" as const, paidAt, transactionId, receiptNumber }
        : inst
    );
    const target = instalments.find((i) => i.id === instalmentId);
    if (!target) throw new Error("Instalment not found in plan");
    if (target.status !== "paid") throw new Error("Instalment could not be marked paid");
    const paidAmount = instalments
      .filter((i) => i.status === "paid")
      .reduce((s, i) => s + i.amount, 0);
    const allPaid = instalments.every((i) => i.status === "paid");
    await this.plansRepo.update(
      planId,
      { instalments, paidAmount, status: allPaid ? "completed" : "active" },
      tenantId
    );
    const updated = await this.plansRepo.findById(planId, tenantId);
    if (!updated) throw new Error("Instalment plan not found after update");
    return updated as InstalmentPlanDocument & { id: string };
  }
}
