import type { CreateFeeDTO, UpdateFeeDTO } from "@/dto";
import type { FeeEntity } from "@/entities/fee.entity";
import type { FeeDocument } from "@/documents/FeeDocument";

function isFiniteNumber(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val);
}

export class FeePersistenceMapper {
  static fromDTO(dto: Partial<CreateFeeDTO> & Record<string, any>): Partial<FeeEntity> {
    return {
      studentId: dto.studentId || "",
      studentName: dto.studentName,
      rollNumber: dto.rollNumber !== undefined ? Number(dto.rollNumber) : undefined,
      classGrade: dto.classGrade,
      section: dto.section,
      feeMonth: dto.feeMonth || "",
      amount: dto.amount,
      amountDue: dto.amountDue,
      amountPaid: isFiniteNumber(dto.amountPaid) ? dto.amountPaid : 0,
      receiptNumber: dto.receiptNumber,
      paidAt: dto.paidAt,
      status: dto.status,
      identity: {
        studentId: dto.studentId || "",
        studentName: dto.studentName,
        rollNumber: dto.rollNumber !== undefined ? Number(dto.rollNumber) : undefined,
        email: dto.email || undefined,
      },
      financial: {
        classGrade: dto.classGrade,
        section: dto.section,
        feeMonth: dto.feeMonth || "",
        amount: dto.amount,
        amountDue: dto.amountDue,
        amountPaid: isFiniteNumber(dto.amountPaid) ? dto.amountPaid : 0,
        receiptNumber: dto.receiptNumber,
        paidAt: dto.paidAt,
        paymentMethod: dto.paymentMethod || "Cash",
        dueDate: dto.dueDate,
        status: dto.status,
        remarks: dto.remarks,
      },
      metadata: {
        version: dto.metadata?.version || 1,
        source: dto.metadata?.source,
      },
    };
  }

  static toFirestore(entity: Partial<FeeEntity> & Record<string, any>, userId: string): FeeDocument {
    const collected = isFiniteNumber(entity.financial?.amountPaid)
      ? Math.max(0, entity.financial.amountPaid)
      : isFiniteNumber(entity.amountPaid)
      ? Math.max(0, entity.amountPaid)
      : 0;

    const assessed = isFiniteNumber(entity.amount)
      ? Math.max(0, entity.amount)
      : isFiniteNumber(entity.financial?.amount)
      ? Math.max(0, entity.financial.amount)
      : collected > 0 ? collected : 5000;

    const outstanding = isFiniteNumber(entity.amountDue)
      ? Math.max(0, entity.amountDue)
      : isFiniteNumber(entity.financial?.amountDue)
      ? Math.max(0, entity.financial.amountDue)
      : Math.max(0, assessed - collected);

    const section = entity.section || entity.financial?.section || entity.studentInfo?.sectionId || "";
    const receiptNumber = entity.receiptNumber || entity.financial?.receiptNumber || entity.paymentDetails?.receiptNumber;
    const paidAt = entity.paidAt || entity.financial?.paidAt || entity.paymentDetails?.paidAt;

    return {
      studentId: entity.identity?.studentId || entity.studentId || "",
      studentName: entity.identity?.studentName || entity.studentName,
      email: entity.identity?.email || entity.email,
      rollNumber: (entity.identity?.rollNumber !== undefined || entity.rollNumber !== undefined)
        ? (Number(entity.identity?.rollNumber ?? entity.rollNumber) || undefined)
        : undefined,
      classGrade: entity.financial?.classGrade || entity.classGrade,
      section,
      feeMonth: entity.financial?.feeMonth || entity.feeMonth || "",
      amountPaid: collected,
      amount: assessed,
      amountDue: outstanding,
      receiptNumber,
      paidAt,
      paymentMethod: entity.financial?.paymentMethod || entity.paymentMethod || "Cash",
      remarks: entity.financial?.remarks || entity.remarks,
      dueDate: entity.financial?.dueDate || entity.dueDate,
      status: entity.financial?.status || entity.status,
      metadata: {
        version: entity.metadata?.version || 1,
        source: entity.metadata?.source,
        createdBy: userId,
        updatedBy: userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    };
  }

  static fromFirestore(doc: FeeDocument): FeeEntity {
    // 1. Resolve Collected (amountPaid): actual verified cash received (never infer from status or assessed fee)
    const collected = isFiniteNumber(doc.amountPaid)
      ? Math.max(0, doc.amountPaid)
      : isFiniteNumber(doc.paymentDetails?.paidAmount)
      ? Math.max(0, doc.paymentDetails.paidAmount)
      : isFiniteNumber(doc.financial?.amountPaid)
      ? Math.max(0, doc.financial.amountPaid)
      : 0;

    // 2. Resolve Assessed (amount): original fee obligation
    let assessed = isFiniteNumber(doc.amount)
      ? Math.max(0, doc.amount)
      : isFiniteNumber(doc.paymentDetails?.amount)
      ? Math.max(0, doc.paymentDetails.amount)
      : isFiniteNumber(doc.financial?.amount)
      ? Math.max(0, doc.financial.amount)
      : isFiniteNumber(doc.amountDue)
      ? Math.max(0, doc.amountDue) + collected
      : collected;

    // 3. Resolve Outstanding Balance (amountDue): amount still owed
    let outstanding: number;
    if (isFiniteNumber(doc.amountDue)) {
      outstanding = Math.max(0, doc.amountDue);
    } else if (isFiniteNumber(doc.paymentDetails?.remainingAmount)) {
      outstanding = Math.max(0, doc.paymentDetails.remainingAmount);
    } else if (isFiniteNumber(doc.financial?.amountDue)) {
      outstanding = Math.max(0, doc.financial.amountDue);
    } else {
      outstanding = Math.max(0, assessed - collected);
    }

    // 4. Resolve Canonical Status (paid, partial, pending)
    let status = (doc.status || doc.paymentDetails?.status || doc.financial?.status || "").toLowerCase().trim();
    if (!status) {
      if (outstanding === 0 && collected > 0) {
        status = "paid";
      } else if (collected > 0 && outstanding > 0) {
        status = "partial";
      } else {
        status = "pending";
      }
    }

    // Clean up classGrade / section duplicate strings
    let classGrade = doc.classGrade || doc.financial?.classGrade || "Class 9";
    let section = doc.section || "";
    if (classGrade.includes("CLASSCLASS") || classGrade.includes("SECTION")) {
      const match = classGrade.match(/CLASS.*?(\d+).*?SECTION\s*([A-Za-z])/i);
      if (match) {
        classGrade = `Class ${match[1]}`;
        section = match[2].toUpperCase();
      } else {
        classGrade = classGrade.replace(/CLASSCLASS/i, "Class").trim();
      }
    }

    // 🛡️ B1 Section Mapping Invariant: Preserve real section, fallback cleanly if missing
    const rollNum = Number(String(doc.rollNumber ?? doc.studentRoll ?? doc.studentName ?? doc.identity?.rollNumber ?? "").replace(/\D/g, ""));
    if (!section) {
      if (rollNum >= 21 && rollNum <= 30) {
        section = "C";
      } else if (rollNum >= 11 && rollNum <= 20) {
        section = "B";
      } else {
        section = "A";
      }
    }

    // T5 (9 Dec 2026): legacy fee docs store the billing month in `month`
    // only (no `feeMonth`). The rest of the codebase already treats `month`
    // as a fallback alias (reconcileTenantFees, DashboardService,
    // tenant-snapshot, shared-metrics) — the mapper was the one place that
    // did not, so a mapped legacy paid record came out with feeMonth ""
    // and month-scoped analytics saw no month / Rs 0 collected.
    const feeMonth = doc.feeMonth || doc.paymentDetails?.billingMonth || doc.financial?.feeMonth || doc.month || "";
    const paymentMethod = doc.paymentMethod || doc.paymentDetails?.paymentMethod || doc.financial?.paymentMethod || "Cash";
    const studentId = doc.studentId || doc.identity?.studentId || "";
    const studentName = doc.studentName || doc.identity?.studentName || "";
    const rollNumber = doc.rollNumber ?? doc.studentRoll ?? doc.identity?.rollNumber;
    const email = doc.email || doc.identity?.email;
    const dueDate = doc.dueDate || doc.financial?.dueDate;
    const remarks = doc.remarks || doc.financial?.remarks;
    // N33 (live-verified 3 Dec 2026): a receipt is proof of money actually
    // collected. Reverting a paid fee to Pending used to leave the old
    // receiptNumber/paidAt in the stored document (a merge-update never
    // removes a field it is not told about), so the ledger showed
    // RCP-202611-XQ7TXG on a PENDING fee. The write paths now delete
    // those fields on revert, but rows stored before this fix still carry
    // them — so a receipt is only surfaced when money was actually
    // collected (amountPaid > 0). A pending/partial-with-zero-collected
    // record never displays a receipt, whatever the stored document says.
    const receiptNumber =
      collected > 0
        ? doc.receiptNumber || doc.paymentDetails?.receiptNumber || doc.financial?.receiptNumber
        : undefined;
    const paidAt =
      collected > 0
        ? doc.paidAt || doc.paymentDetails?.paidAt || doc.financial?.paidAt
        : undefined;

    return {
      feeId: doc.id || "",
      id: doc.id || "",
      identity: {
        studentId,
        studentName,
        rollNumber,
        email,
      },
      financial: {
        classGrade,
        feeMonth,
        amountPaid: collected,
        paymentMethod,
        dueDate,
        status,
        remarks,
        receiptNumber,
        paidAt,
      },
      metadata: {
        version: doc.metadata?.version ?? 1,
        source: doc.metadata?.source ?? "web",
        createdBy: doc.metadata?.createdBy,
        updatedBy: doc.metadata?.updatedBy,
        createdAt: doc.metadata?.createdAt,
        updatedAt: doc.metadata?.updatedAt,
      },
      tenantId: doc.tenantId,
      createdBy: doc.metadata?.createdBy,
      updatedBy: doc.metadata?.updatedBy,
      createdAt: doc.metadata?.createdAt,
      updatedAt: doc.metadata?.updatedAt,

      // Flat Compatibility Fields
      studentId,
      studentName,
      rollNumber,
      studentRoll: rollNumber,
      email,
      classGrade,
      section,
      feeMonth,
      amountPaid: collected,
      amountDue: outstanding,
      amount: assessed,
      paymentMethod,
      dueDate,
      status,
      remarks,
      receiptNumber,
      paidAt,
    };
  }
}
