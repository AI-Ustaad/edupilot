// services/fees.service.ts
import { FeesRepository } from "@/repositories/fees.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { LedgerService } from "./ledger.service";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { CreateFeeSchema, UpdateFeeSchema } from "@/dto";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import type { IFeesRepository, FeeBatchOperation } from "@/interfaces/IFeesRepository";
import type { IStudentRepository } from "@/interfaces/IStudentRepository";
import type { IFeesService } from "@/interfaces/IFeesService";
import type { FeeEntity } from "@/entities/fee.entity";
import type { FeeDocument } from "@/documents/FeeDocument";
import type { CreateFeeDTO, UpdateFeeDTO } from "@/dto";
import type { PaginatedResult } from "@/types/api";
import { FeePersistenceMapper } from "@/lib/mappers/FeePersistenceMapper";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { computeFeeSummary, filterFeesByMonth, pickCanonicalFeeRecord } from "@/lib/aggregations/shared-metrics";
import { compareLedgerRecords } from "@/lib/students/rollNumbers";

import { FieldValue } from "firebase-admin/firestore";

export function normalizeBillingMonth(raw?: string): {
  monthName: string;
  year: string;
  key: string;
  label: string;
  monthNum: string;
} {
  const str = (raw || "November 2026").toString().trim();
  const parts = str.split(/\s+/);
  let monthName = parts[0] || "November";
  monthName = monthName.charAt(0).toUpperCase() + monthName.slice(1).toLowerCase();
  const year = parts[1] || "2026";
  const monthsMap: Record<string, string> = {
    january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
    july: "07", august: "08", september: "09", october: "10", november: "11", december: "12"
  };
  const monthNum = monthsMap[monthName.toLowerCase()] || "11";
  const key = `${monthName.slice(0, 3).toLowerCase()}_${year}`;
  const label = `${monthName} ${year}`;
  return { monthName, year, key, label, monthNum };
}

/**
 * N39 — ONE shared helper for the current billing month.
 *
 * The billing month used to be hardcoded as "November 2026" in three
 * places (dashboard aggregation, the fees auto-seed, the new-student fee
 * record), so the December rollover was impossible without a code change.
 * Every default / fallback billing month must come from here, never from a
 * literal month string. The shape matches normalizeBillingMonth so the two
 * are interchangeable as { monthName, year, key, label, monthNum }.
 *
 * NOTE: normalizeBillingMonth itself is deliberately NOT changed — its
 * "November 2026" default for a missing input is also relied on by
 * PayrollService and by existing tests, and payroll month handling is out
 * of scope for N39.
 */
export interface BillingMonth {
  monthName: string;
  year: string;
  key: string;
  label: string;
  monthNum: string;
}

const BILLING_MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const BILLING_MONTH_INDEX: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

export function getCurrentBillingMonth(now: Date = new Date()): BillingMonth {
  const monthIdx = now.getMonth() + 1;
  const monthName = BILLING_MONTH_NAMES[monthIdx - 1];
  const year = String(now.getFullYear());
  const monthNum = String(monthIdx).padStart(2, "0");
  return {
    monthName,
    year,
    key: `${monthName.slice(0, 3).toLowerCase()}_${year}`,
    label: `${monthName} ${year}`,
    monthNum,
  };
}

/**
 * N39 — derive the dashboard's billing month from the data: the latest
 * feeMonth present among the tenant's fee records (full month names and
 * 3-letter abbreviations both parse; unparseable values are skipped).
 * Falls back to the current calendar month (getCurrentBillingMonth) when
 * there are no records or none carries a parseable month — so a fresh
 * tenant, or a tenant whose billing has not started yet, still shows a
 * sane current month instead of a stale hardcoded one.
 */
export function resolveLatestBillingMonth(records: any[], now: Date = new Date()): BillingMonth {
  let latest: BillingMonth | null = null;
  let latestOrder = -Infinity;
  for (const record of records || []) {
    // F2: month resolution uses the same field order as
    // FeePersistenceMapper.fromFirestore (feeMonth, then
    // paymentDetails.billingMonth, then financial.feeMonth, then
    // month), so the latest month can never be a month the month
    // filter cannot see.
    const raw = (record?.feeMonth || record?.paymentDetails?.billingMonth || record?.financial?.feeMonth || record?.month || "").toString().trim();
    if (!raw) continue;
    const parts = raw.split(/\s+/);
    const monthIdx = BILLING_MONTH_INDEX[(parts[0] || "").toLowerCase()];
    if (!monthIdx) continue;
    const yearPart = parts[1] || "";
    const year = /^\d{4}$/.test(yearPart) ? yearPart : "2026";
    const order = Number(year) * 12 + monthIdx;
    if (!Number.isFinite(order) || order <= latestOrder) continue;
    latestOrder = order;
    const monthName = BILLING_MONTH_NAMES[monthIdx - 1];
    const monthNum = String(monthIdx).padStart(2, "0");
    latest = {
      monthName,
      year,
      key: `${monthName.slice(0, 3).toLowerCase()}_${year}`,
      label: `${monthName} ${year}`,
      monthNum,
    };
  }
  return latest ?? getCurrentBillingMonth(now);
}

export class FeesService implements IFeesService {
  private audit: AuditService;
  private validation: ValidationService;
  private repository: IFeesRepository;
  private ledgerService: LedgerService;
  private studentRepository: IStudentRepository;

  constructor(repository?: IFeesRepository, ledgerService?: LedgerService, studentRepository?: IStudentRepository) {
    this.repository = repository ?? new FeesRepository();
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.ledgerService = ledgerService ?? new LedgerService();
    this.studentRepository = studentRepository ?? new StudentRepository();
  }

  private async reconcileTenantFees(tenantId: string): Promise<void> {
    try {
      // T11: reads and writes go through repositories, never adminDb.
      // Both reads resolve to [] on failure, as the old per-query
      // .catch(() => ({ docs: [] })) did.
      const [studentsRaw, feeDocs] = await Promise.all([
        this.studentRepository.listRawByTenant(tenantId).catch(() => []),
        this.repository.listRawByTenant(tenantId).catch(() => []),
      ]);

      const activeStudents = (studentsRaw as any[])
        .filter((s: any) => (s.status || "active").toLowerCase() === "active");

      const studentMap = new Map<string, any>();
      for (const s of activeStudents) {
        studentMap.set(s.id, s);
      }

      const docs = feeDocs as (FeeDocument & { id: string })[];
      const byStudentMonth = new Map<string, any[]>();
      // N39: the seed month is the CURRENT calendar month, never a
      // hardcoded "November 2026" — otherwise every auto-seeded record
      // keeps landing in November after billing rolls over.
      const currentNorm = getCurrentBillingMonth();

      // T11: mutations are collected as batch ops from the single
      // snapshot above and committed once via the repository — the same
      // shape as the old inline batch (update-then-delete of one doc
      // still deletes it, because ops apply in order).
      const ops: FeeBatchOperation[] = [];
      const queueUpdate = (id: string, data: Record<string, unknown>) => {
        ops.push({ op: "update", id, data });
      };
      const queueDelete = (id: string) => {
        ops.push({ op: "delete", id });
      };

      for (const d of docs) {
        const data = d as any;
        const studentId = data.studentId || "";
        const m = (data.feeMonth || data.month || getCurrentBillingMonth().label).toString().trim();
        const norm = normalizeBillingMonth(m);
        const key = `${studentId}_${norm.key}`;
        if (!byStudentMonth.has(key)) {
          byStudentMonth.set(key, []);
        }
        byStudentMonth.get(key)!.push({ id: d.id, data, norm });

        // Ensure section & class accurately match student roster
        const student = studentMap.get(studentId);
        if (student) {
          const targetSec = cleanSectionName(student.section || "A");
          const targetClass = formatClassLabel(student.classGrade || "Class 10");
          if (data.section !== targetSec || data.classGrade !== targetClass) {
            queueUpdate(d.id, {
              section: targetSec,
              classGrade: targetClass,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }

      // 1. Reconcile existing records (deduplicate & heal amount <= 0)
      // F2: the survivor is the shared canonical record
      // (pickCanonicalFeeRecord — paid preferred, then the canonical
      // `fee_<student>_<month>` doc, then most recent, then lowest
      // id), the same rule the Dashboard dedupes by. The old pick —
      // first paid in Firestore order, else the canonical doc id or
      // `records[0]` — depended on Firestore's unordered return
      // order, so different reconcile runs kept different duplicates
      // and the Dashboard total moved between loads (live 9 Dec 2026:
      // Gross 220,000 vs 220,213 vs 220,911).
      for (const [, records] of byStudentMonth.entries()) {
        const winner = pickCanonicalFeeRecord(records.map((r) => ({ ...r.data, id: r.id })));
        const primaryRec = records.find((r) => r.id === winner?.id) ?? records[0];
        // Delete every non-winner.
        for (const rec of records) {
          if (rec.id !== primaryRec.id) {
            queueDelete(rec.id);
          }
        }
        // Audit 29 Dec 2026 (round 2): explicit Rs 0 is a real fee
        // (concession/free), not corruption to "heal" to 5,000. Only a
        // MISSING amount is healed; 0 is preserved exactly.
        const rawAmount = primaryRec.data.amount ?? primaryRec.data.amountDue;
        if ((primaryRec.data.status || "").toLowerCase() === "paid") {
          const currentPaid = Number(primaryRec.data.amountPaid || 0);
          const currentAssessed = rawAmount === undefined || rawAmount === null ? currentPaid : Number(rawAmount);
          if (currentPaid <= 0 && currentAssessed > 0) {
            queueUpdate(primaryRec.id, {
              amount: currentAssessed,
              amountPaid: currentAssessed,
              amountDue: 0,
              status: "paid",
              updatedAt: new Date().toISOString(),
            });
          }
        } else if (rawAmount === undefined || rawAmount === null || rawAmount === "") {
          queueUpdate(primaryRec.id, {
            amount: 5000,
            amountDue: 5000,
            amountPaid: 0,
            status: "Pending",
            updatedAt: new Date().toISOString(),
          });
        }
      }

      // 2. Auto-seed missing monthly fee records for active students (current billing month)
      for (const student of activeStudents) {
        const key = `${student.id}_${currentNorm.key}`;
        const existingRecords = byStudentMonth.get(key) || [];
        if (existingRecords.length === 0) {
          const feeDocId = `fee_${student.id}_${currentNorm.key.replace("_", "")}`;
          const amount = student.monthlyFee === undefined || student.monthlyFee === null || student.monthlyFee === "" ? 5000 : Number(student.monthlyFee) || 0;
          // Explicit monthlyFee 0 = no fee: never seed a record that a
          // later reconcile could resurrect as Rs 5,000.
          if (amount === 0 && student.monthlyFee !== undefined && student.monthlyFee !== null && student.monthlyFee !== "") continue;
          const newFeeDoc = {
            id: feeDocId,
            tenantId,
            studentId: student.id,
            studentName: student.fullName || student.name || "Student",
            rollNumber: student.rollNumber || "",
            classGrade: formatClassLabel(student.classGrade || student.className || "Class 10"),
            section: cleanSectionName(student.section || "A"),
            feeMonth: currentNorm.label,
            month: currentNorm.label,
            amount,
            amountDue: amount,
            amountPaid: 0,
            status: "Pending",
            paymentMethod: "Cash",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          ops.push({ op: "set", id: feeDocId, data: newFeeDoc });
        }
      }

      if (ops.length > 0) {
        await this.repository.applyBatch(tenantId, ops);
      }
    } catch {
      // non-fatal
    }
  }

  async createFee(data: CreateFeeDTO, tenantId: string, userId?: string): Promise<FeeEntity> {
    const parsed = this.validation.validateOrThrow(CreateFeeSchema, data);
    const normalized = normalizeBillingMonth(parsed.feeMonth);
    const effectiveMonth = normalized.label;
    parsed.feeMonth = effectiveMonth;

    const isPaid = (parsed.status || "paid").toLowerCase() === "paid";
    // Explicit 0 stays 0 (29 Dec round 2); only a missing amount falls
    // back to amountPaid, then the Rs 5,000 default.
    const amountAssessed = parsed.amount === undefined || parsed.amount === null
      ? (Number(parsed.amountPaid) > 0 ? Number(parsed.amountPaid) : 5000)
      : Number(parsed.amount) || 0;
    const amountPaid = isPaid
      ? (parsed.amountPaid === undefined || parsed.amountPaid === null ? amountAssessed : Number(parsed.amountPaid) || 0)
      : 0;
    const amountDue = isPaid ? 0 : amountAssessed;
    const feeDocId = `fee_${parsed.studentId}_${normalized.key.replace("_", "")}`;

    // Receipt-preserve (29 Dec 2026, live: a November receipt number
    // changed after a re-save): the
    // Fees page never sends receiptNumber, so every paid re-save used to
    // mint a fresh random receipt and overwrite the canonical doc — a
    // receipt number already handed to a parent must never change. On a
    // paid re-save with no client receipt, reuse the prior record's
    // receipt (canonical doc first, then any same-month legacy duplicate
    // the prune below would delete); mint only on first paid creation.
    // paidAt is preserved the same way so a re-save does not move the
    // payment date.
    let priorReceipt: string | undefined;
    let priorPaidAt: string | undefined;
    if (isPaid && !parsed.receiptNumber) {
      const readReceipt = (doc: unknown): void => {
        const d = doc as Record<string, any> | null;
        if (!d || priorReceipt) return;
        const found = d.receiptNumber || d.paymentDetails?.receiptNumber || d.financial?.receiptNumber;
        if (found) {
          priorReceipt = String(found);
          const foundPaidAt = d.paidAt || d.paymentDetails?.paidAt || d.financial?.paidAt;
          if (foundPaidAt) priorPaidAt = String(foundPaidAt);
        }
      };
      readReceipt(await this.repository.findById(feeDocId, tenantId).catch(() => null));
      if (!priorReceipt && parsed.studentId) {
        const existing = await this.repository
          .findByTenantAndStudent(tenantId, parsed.studentId)
          .catch(() => []);
        for (const d of existing) {
          const m = ((d as any).feeMonth || (d as any).month || "").toLowerCase().trim();
          if (m.includes(normalized.monthName.toLowerCase().slice(0, 3))) readReceipt(d);
          if (priorReceipt) break;
        }
      }
    }
    const receiptNumber = isPaid
      ? (parsed.receiptNumber || priorReceipt || `RCP-${normalized.year}${normalized.monthNum}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`)
      : undefined;
    const paidAt = isPaid ? (parsed.paidAt || priorPaidAt || new Date().toISOString()) : undefined;

    const entity = FeePersistenceMapper.fromDTO({
      ...parsed,
      amount: amountAssessed,
      amountPaid,
      amountDue,
      receiptNumber,
      paidAt,
      status: isPaid ? "paid" : (parsed.status || "pending"),
    });

    const document = FeePersistenceMapper.toFirestore(entity, userId || "");
    document.tenantId = tenantId;
    document.feeMonth = effectiveMonth;

    document.id = feeDocId;

    // N33 (live-verified 3 Dec 2026): reverting a paid fee to Pending left
    // the old receipt on the row (RCP-202611-XQ7TXG on a PENDING fee).
    // createFee builds receiptNumber/paidAt as `undefined` for an unpaid
    // fee, and Firestore runs with `ignoreUndefinedProperties: true`
    // (lib/firebase-admin.ts), so a merge-update silently drops those
    // keys and the stored receipt survives the revert. When the new
    // state is unpaid, delete the stored receipt fields outright — but
    // only when a prior record actually has them: FieldValue.delete()
    // is only valid in update(), never in set(), so a brand-new pending
    // record simply omits the keys instead.
    if (!isPaid) {
      const prior = await this.repository
        .findById(feeDocId, tenantId)
        .catch(() => null);
      const priorDoc = prior as unknown as Record<string, unknown> | null;
      if (priorDoc && (priorDoc.receiptNumber || priorDoc.paidAt)) {
        document.receiptNumber = FieldValue.delete() as unknown as string;
        document.paidAt = FieldValue.delete() as unknown as string;
      } else {
        delete document.receiptNumber;
        delete document.paidAt;
      }
    }

    // Prune any legacy or duplicate records for this student and month
    // (T11: via the repository — the old code queried adminDb directly).
    try {
      if (parsed.studentId) {
        const existing = await this.repository.findByTenantAndStudent(tenantId, parsed.studentId);
        for (const d of existing) {
          const m = ((d as any).feeMonth || (d as any).month || "").toLowerCase().trim();
          if (m.includes(normalized.monthName.toLowerCase().slice(0, 3))) {
            if (d.id !== feeDocId) {
              await this.repository.delete(d.id, tenantId).catch(() => {});
            }
          }
        }
      }
    } catch {
      // non-fatal
    }

    const savedDoc = await this.repository.save(document, tenantId);
    const id = savedDoc.id || feeDocId;

    await invalidateCache(`dashboard:${tenantId}`);
    await invalidateCache(`fees:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "fee.created",
        userId,
        tenantId,
        entityId: id,
        entityType: "fee",
        metadata: { studentId: parsed.studentId, amount: amountPaid, month: effectiveMonth },
      });
    }

    await eventBus.publish(EVENTS.FEE_COLLECTED, {
      tenantId,
      feeId: id,
      studentId: parsed.studentId,
      amount: amountPaid,
      month: effectiveMonth,
      collectedBy: userId,
    }, tenantId);

    if (amountPaid > 0) {
      try {
        await this.ledgerService.createEntry({
          type: "income",
          description: `Fee collected for ${parsed.studentName || parsed.studentId} (${effectiveMonth})`,
          amount: amountPaid,
          tenantId,
          createdBy: userId || "system",
        }, tenantId);
      } catch (err) {
        console.warn("[FeesService] Failed to record income ledger entry on fee collection:", err);
      }
    }

    const created = await this.repository.findById(id, tenantId);
    if (!created) return FeePersistenceMapper.fromFirestore({ ...document, id, tenantId });
    return FeePersistenceMapper.fromFirestore(created);
  }

  async getFeeById(tenantId: string, id: string): Promise<FeeEntity | null> {
    const doc = await this.repository.findById(id, tenantId);
    if (!doc) return null;
    return FeePersistenceMapper.fromFirestore(doc);
  }

  async listFees(
    tenantId: string,
    filtersOrStudentId?: string | { studentId?: string; month?: string; classGrade?: string; section?: string },
    page = 1,
    limit = 100
  ): Promise<PaginatedResult<FeeEntity>> {
    // 100% Live Reconciliation: self-heal stale 0 amount records & deduplicate same-month rows
    await this.reconcileTenantFees(tenantId);

    let fees: FeeDocument[];
    const filters = typeof filtersOrStudentId === "string"
      ? { studentId: filtersOrStudentId }
      : filtersOrStudentId || {};
    
    if (filters.studentId) {
      fees = await (this.repository as FeesRepository).findByStudent(tenantId, filters.studentId, page * limit);
    } else {
      fees = await this.repository.findAll(tenantId);
    }

    if (filters.month) {
      // F2: the one shared canonical "Month YYYY" rule (same as the
      // Dashboard and Analytics) — a December 2025 record never counts
      // in December 2026, and a bare "December" month canonicalizes to
      // December 2026. The old prefix-only match counted cross-year
      // records the other paths excluded.
      fees = filterFeesByMonth(fees, filters.month);
    }
    if (filters.classGrade) {
      const normTarget = formatClassLabel(filters.classGrade).toLowerCase();
      fees = fees.filter(f => {
        const cg = formatClassLabel(f.classGrade || f.studentInfo?.classId || f.financial?.classGrade || "").toLowerCase();
        return cg === normTarget;
      });
    }
    if (filters.section) {
      const normSec = cleanSectionName(filters.section).toLowerCase();
      fees = fees.filter(f => {
        const sec = cleanSectionName(f.section || f.studentInfo?.sectionId || f.financial?.section || "").toLowerCase();
        return sec === normSec;
      });
    }

    // B29 — sort strictly by roll number; records without one go last.
    // (The old comparator fell back to a name comparison whenever either
    // record lacked a roll number, which is intransitive and interleaved
    // roll-less records in the middle of the sequence.)
    fees.sort(compareLedgerRecords);

    const start = (page - 1) * limit;
    const end = start + limit;
    const paginatedFees = fees.slice(start, end);

    return {
      data: paginatedFees.map(doc => FeePersistenceMapper.fromFirestore(doc)),
      total: fees.length,
      page,
      totalPages: Math.ceil(fees.length / limit) || 1,
    };
  }

  async findByStudent(tenantId: string, studentId: string, limit = 100): Promise<FeeEntity[]> {
    const docs = await this.repository.findByStudent(tenantId, studentId, limit);
    return docs.map(doc => FeePersistenceMapper.fromFirestore(doc));
  }

  async updateFee(tenantId: string, id: string, data: UpdateFeeDTO, userId?: string): Promise<FeeEntity> {
    const existing = await this.repository.findById(id, tenantId);
    if (!existing) throw new Error("Fee record not found");

    const entity = FeePersistenceMapper.fromDTO(data);
    const document = FeePersistenceMapper.toFirestore(entity, userId || "");
    const updatePayload: Record<string, unknown> = { ...document, updatedBy: userId || "system", updatedAt: new Date() };
    Object.keys(updatePayload).forEach(key => {
      if (updatePayload[key as keyof typeof updatePayload] === undefined) {
        delete updatePayload[key as keyof typeof updatePayload];
      }
    });

    // N33 (same hole as createFee, via the PUT path): the strip-undefined
    // loop above drops receiptNumber/paidAt when the caller does not send
    // them, so a PUT that reverts a paid fee to Pending leaves the stored
    // receipt in place — a merge-update never removes a field it is not
    // told about. A receipt is proof of money actually collected, so when
    // the resulting state is unpaid AND nothing was collected, delete the
    // stored receipt fields explicitly. (A paid record, or a partial
    // payment with money collected, keeps its receipt.)
    const effectiveStatus = String(
      (data as Record<string, unknown>).status ??
        (existing as unknown as Record<string, unknown>).status ??
        ""
    ).toLowerCase();
    const effectivePaid = Number(
      (data as Record<string, unknown>).amountPaid ??
        (existing as unknown as Record<string, unknown>).amountPaid ??
        0
    );
    const hasPayment = Number.isFinite(effectivePaid) && effectivePaid > 0;
    if (effectiveStatus !== "paid" && !hasPayment) {
      updatePayload.receiptNumber = FieldValue.delete();
      updatePayload.paidAt = FieldValue.delete();
    }

    await this.repository.update(id, updatePayload, tenantId);
    const updated = await this.repository.findById(id, tenantId);
    if (!updated) throw new Error("Fee record not found after update");

    await invalidateCache(`dashboard:${tenantId}`);
    await invalidateCache(`fees:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "fee.updated",
        userId,
        tenantId,
        entityId: id,
        entityType: "fee",
        metadata: { updates: data },
      });
    }

    await eventBus.publish(EVENTS.FEE_UPDATED, {
      tenantId,
      feeId: id,
      updates: data,
      updatedBy: userId,
    }, tenantId);

    return FeePersistenceMapper.fromFirestore(updated);
  }

  async deleteFee(tenantId: string, id: string, userId?: string): Promise<void> {
    const fee = await this.repository.findById(id, tenantId);
    await this.repository.delete(id, tenantId);

    await invalidateCache(`dashboard:${tenantId}`);
    await invalidateCache(`fees:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "fee.deleted",
        userId,
        tenantId,
        entityId: id,
        entityType: "fee",
        metadata: { studentName: fee?.studentName, amount: fee?.amountPaid },
      });
    }

    await eventBus.publish(EVENTS.FEE_DELETED, {
      tenantId,
      feeId: id,
      studentId: fee?.studentId || "",
      deletedBy: userId,
    }, tenantId);
  }

  async getTotalRevenue(tenantId: string): Promise<number> {
    return (this.repository as FeesRepository).getTotalRevenue(tenantId);
  }

  async getRecentPayments(tenantId: string, limit = 5): Promise<FeeEntity[]> {
    const fees = await (this.repository as FeesRepository).getRecentPayments(tenantId, limit);
    return fees.map(doc => FeePersistenceMapper.fromFirestore(doc));
  }
}
