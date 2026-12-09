// __tests__/lib/mappers/fee-persistence-mapper-n33.test.ts
// N33 (live-verified 3 Dec 2026): after Ayaan Shah's fee was reverted
// from Paid to Pending, his ledger row still showed receipt
// RCP-202611-XQ7TXG on a PENDING fee. The stored document kept the old
// receipt (a merge-update never removes a field it is not told about),
// so the read mapper must not surface a receipt for a fee where no money
// was collected: a receipt is proof of payment, and a pending record has
// none. Rows stored before the write-path fix still carry the stale
// receipt in Firestore — this read-side rule is what stops them
// displaying as if paid.
import { FeePersistenceMapper } from "@/lib/mappers/FeePersistenceMapper";

const baseDoc = {
  id: "fee_student-ayaan_nov2026",
  tenantId: "tenant-alpha",
  studentId: "student-ayaan",
  studentName: "Ayaan Shah",
  rollNumber: 5,
  classGrade: "Class 1",
  section: "A",
  feeMonth: "November 2026",
  amount: 5000,
  amountDue: 5000,
  amountPaid: 0,
  status: "pending",
  receiptNumber: "RCP-202611-XQ7TXG",
  paidAt: "2026-11-20T10:00:00.000Z",
  paymentMethod: "Cash",
} as any;

describe("FeePersistenceMapper.fromFirestore — N33 stale receipt", () => {
  test("the live defect: a PENDING fee with a stale stored receipt shows no receipt", () => {
    const entity = FeePersistenceMapper.fromFirestore({ ...baseDoc });
    expect(entity.status).toBe("pending");
    expect(entity.amountPaid).toBe(0);
    expect(entity.receiptNumber).toBeUndefined();
    expect(entity.paidAt).toBeUndefined();
    expect(entity.financial.receiptNumber).toBeUndefined();
    expect(entity.financial.paidAt).toBeUndefined();
  });

  test("a stale receipt nested under financial/paymentDetails is stripped the same way", () => {
    const entity = FeePersistenceMapper.fromFirestore({
      ...baseDoc,
      receiptNumber: undefined,
      paidAt: undefined,
      financial: { receiptNumber: "RCP-202611-XQ7TXG", paidAt: "2026-11-20T10:00:00.000Z" },
    } as any);
    expect(entity.receiptNumber).toBeUndefined();
    expect(entity.paidAt).toBeUndefined();
  });

  test("a PAID fee keeps its receipt", () => {
    const entity = FeePersistenceMapper.fromFirestore({
      ...baseDoc,
      status: "paid",
      amountPaid: 5000,
      amountDue: 0,
    });
    expect(entity.status).toBe("paid");
    expect(entity.receiptNumber).toBe("RCP-202611-XQ7TXG");
    expect(entity.paidAt).toBe("2026-11-20T10:00:00.000Z");
  });

  test("a PARTIAL fee with money collected keeps its receipt", () => {
    const entity = FeePersistenceMapper.fromFirestore({
      ...baseDoc,
      status: "partial",
      amountPaid: 2500,
      amountDue: 2500,
    });
    expect(entity.receiptNumber).toBe("RCP-202611-XQ7TXG");
  });

  test("a partial fee with zero collected shows no receipt", () => {
    const entity = FeePersistenceMapper.fromFirestore({
      ...baseDoc,
      status: "partial",
      amountPaid: 0,
      amountDue: 5000,
    });
    expect(entity.receiptNumber).toBeUndefined();
  });
});

describe("FeePersistenceMapper.fromFirestore — T5 legacy `month` alias", () => {
  test("a legacy doc storing the billing month only in `month` keeps it as feeMonth", () => {
    const { feeMonth, ...withoutFeeMonth } = baseDoc as any;
    const entity = FeePersistenceMapper.fromFirestore({
      ...withoutFeeMonth,
      month: "November 2026",
      status: "paid",
      amountPaid: 5000,
      amountDue: 0,
    });
    expect(entity.feeMonth).toBe("November 2026");
    expect(entity.financial.feeMonth).toBe("November 2026");
  });

  test("`feeMonth` still wins over `month` when both are present", () => {
    const entity = FeePersistenceMapper.fromFirestore({
      ...baseDoc,
      month: "October 2026",
    });
    expect(entity.feeMonth).toBe("November 2026");
  });
});
