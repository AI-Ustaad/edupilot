// services/fees.service.ts
import { FeesRepository } from "@/repositories/fees.repository";
import { LedgerService } from "./ledger.service";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { CreateFeeSchema, UpdateFeeSchema } from "@/dto";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import type { IFeesRepository } from "@/interfaces/IFeesRepository";
import type { IFeesService } from "@/interfaces/IFeesService";
import type { FeeEntity } from "@/entities/fee.entity";
import type { FeeDocument } from "@/documents/FeeDocument";
import type { CreateFeeDTO, UpdateFeeDTO } from "@/dto";
import type { PaginatedResult } from "@/types/api";
import { FeePersistenceMapper } from "@/lib/mappers/FeePersistenceMapper";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { computeFeeSummary } from "@/lib/aggregations/shared-metrics";
import { compareLedgerRecords } from "@/lib/students/rollNumbers";

import { adminDb } from "@/lib/firebase-admin";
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

export class FeesService implements IFeesService {
  private audit: AuditService;
  private validation: ValidationService;
  private repository: IFeesRepository;
  private ledgerService: LedgerService;

  constructor(repository?: IFeesRepository, ledgerService?: LedgerService) {
    this.repository = repository ?? new FeesRepository();
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.ledgerService = ledgerService ?? new LedgerService();
  }

  private async reconcileTenantFees(tenantId: string): Promise<void> {
    try {
      const db = (this.repository as any).db || adminDb;
      if (!db?.collection) return;

      const [studentsSnap, snap] = await Promise.all([
        db.collection("students").where("tenantId", "==", tenantId).get().catch(() => ({ docs: [] })),
        db.collection("fees").where("tenantId", "==", tenantId).get().catch(() => ({ docs: [] })),
      ]);

      const activeStudents = studentsSnap.docs
        .map((d: any) => ({ id: d.id, ...d.data() }))
        .filter((s: any) => (s.status || "active").toLowerCase() === "active");

      const studentMap = new Map<string, any>();
      for (const s of activeStudents) {
        studentMap.set(s.id, s);
      }

      const docs = snap.docs;
      const byStudentMonth = new Map<string, any[]>();
      const currentNorm = normalizeBillingMonth("November 2026");

      const batch = db.batch ? db.batch() : null;
      let mutationCount = 0;

      for (const d of docs) {
        const data = d.data();
        const studentId = data.studentId || "";
        const m = (data.feeMonth || data.month || "November 2026").toString().trim();
        const norm = normalizeBillingMonth(m);
        const key = `${studentId}_${norm.key}`;
        if (!byStudentMonth.has(key)) {
          byStudentMonth.set(key, []);
        }
        byStudentMonth.get(key)!.push({ ref: d.ref, id: d.id, data, norm });

        // Ensure section & class accurately match student roster
        const student = studentMap.get(studentId);
        if (student) {
          const targetSec = cleanSectionName(student.section || "A");
          const targetClass = formatClassLabel(student.classGrade || "Class 10");
          if (data.section !== targetSec || data.classGrade !== targetClass) {
            const updatePayload = {
              section: targetSec,
              classGrade: targetClass,
              updatedAt: new Date().toISOString(),
            };
            if (batch) {
              batch.update(d.ref, updatePayload);
              mutationCount++;
            } else {
              await d.ref.update(updatePayload).catch(() => {});
            }
          }
        }
      }

      // 1. Reconcile existing records (deduplicate & heal amount <= 0)
      for (const [, records] of byStudentMonth.entries()) {
        const paidRecord = records.find(r => (r.data.status || "").toLowerCase() === "paid");
        if (paidRecord) {
          // Keep only the paid record, delete duplicate unpaid or extra records
          for (const rec of records) {
            if (rec.id !== paidRecord.id) {
              if (batch) {
                batch.delete(rec.ref);
                mutationCount++;
              } else {
                await rec.ref.delete().catch(() => {});
              }
            }
          }
          // Preserve and ensure paidRecord amount is valid
          const currentPaid = Number(paidRecord.data.amountPaid || 0);
          const currentAssessed = Number(paidRecord.data.amount || 5000);
          const effectivePaid = currentPaid > 0 ? currentPaid : (currentAssessed > 0 ? currentAssessed : 5000);
          if (currentPaid <= 0 || currentAssessed <= 0) {
            const updatePayload = {
              amount: currentAssessed > 0 ? currentAssessed : 5000,
              amountPaid: effectivePaid,
              amountDue: 0,
              status: "paid",
              updatedAt: new Date().toISOString(),
            };
            if (batch) {
              batch.update(paidRecord.ref, updatePayload);
              mutationCount++;
            } else {
              await paidRecord.ref.update(updatePayload).catch(() => {});
            }
          }
        } else {
          // If multiple unpaid records exist, keep only the canonical deterministic one and delete duplicates
          const canonicalDocId = records[0].data.studentId
            ? `fee_${records[0].data.studentId}_${currentNorm.key.replace("_", "")}`
            : "";
          const primaryRec = records.find(r => r.id === canonicalDocId) || records[0];
          for (const rec of records) {
            if (rec.id !== primaryRec.id) {
              if (batch) {
                batch.delete(rec.ref);
                mutationCount++;
              } else {
                await rec.ref.delete().catch(() => {});
              }
            }
          }
          // Ensure amount is 5000
          const currentAmount = Number(primaryRec.data.amount || primaryRec.data.amountDue || 0);
          if (currentAmount <= 0) {
            const updatePayload = {
              amount: 5000,
              amountDue: 5000,
              amountPaid: 0,
              status: "Pending",
              updatedAt: new Date().toISOString(),
            };
            if (batch) {
              batch.update(primaryRec.ref, updatePayload);
              mutationCount++;
            } else {
              await primaryRec.ref.update(updatePayload).catch(() => {});
            }
          }
        }
      }

      // 2. Auto-seed missing monthly fee records for active students (November 2026)
      for (const student of activeStudents) {
        const key = `${student.id}_${currentNorm.key}`;
        const existingRecords = byStudentMonth.get(key) || [];
        if (existingRecords.length === 0) {
          const feeDocId = `fee_${student.id}_${currentNorm.key.replace("_", "")}`;
          const amount = Number(student.monthlyFee) || 5000;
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
          if (batch) {
            batch.set(db.collection("fees").doc(feeDocId), newFeeDoc);
            mutationCount++;
          } else {
            await db.collection("fees").doc(feeDocId).set(newFeeDoc).catch(() => {});
          }
        }
      }

      if (batch && mutationCount > 0) {
        await batch.commit().catch(() => {});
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
    const amountAssessed = Number(parsed.amount) || (Number(parsed.amountPaid) > 0 ? Number(parsed.amountPaid) : 5000);
    const amountPaid = isPaid ? (Number(parsed.amountPaid) > 0 ? Number(parsed.amountPaid) : amountAssessed) : 0;
    const amountDue = isPaid ? 0 : amountAssessed;
    const receiptNumber = isPaid
      ? (parsed.receiptNumber || `RCP-${normalized.year}${normalized.monthNum}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`)
      : undefined;
    const paidAt = isPaid ? (parsed.paidAt || new Date().toISOString()) : undefined;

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

    const feeDocId = `fee_${parsed.studentId}_${normalized.key.replace("_", "")}`;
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
    try {
      const db = (this.repository as any).db || adminDb;
      if (db?.collection && parsed.studentId) {
        const existingSnap = await db.collection("fees")
          .where("tenantId", "==", tenantId)
          .where("studentId", "==", parsed.studentId)
          .get();
        if (!existingSnap.empty) {
          for (const d of existingSnap.docs) {
            const m = (d.data().feeMonth || d.data().month || "").toLowerCase().trim();
            if (m.includes(normalized.monthName.toLowerCase().slice(0, 3))) {
              if (d.id !== feeDocId) {
                await d.ref.delete().catch(() => {});
              }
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
      const targetMonth = filters.month.trim().toLowerCase();
      const monthPrefix = targetMonth.slice(0, 3);
      fees = fees.filter(f => {
        const m = (f.feeMonth || f.paymentDetails?.billingMonth || f.financial?.feeMonth || "").toString().trim().toLowerCase();
        return m === targetMonth || m.includes(monthPrefix) || targetMonth.includes(m.slice(0, 3));
      });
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
