// __tests__/services/fees-receipt-clear-n33.test.ts
// N33 (live-verified 3 Dec 2026): after Ayaan Shah's fee was reverted
// from Paid to Pending, his ledger row still showed receipt
// RCP-202611-XQ7TXG on a PENDING fee. Root cause: both write paths
// build receiptNumber/paidAt as `undefined` for an unpaid fee, and
// Firestore runs with `ignoreUndefinedProperties: true`, so a
// merge-update silently drops those keys and the stored receipt survives.
// The fix deletes the stored receipt fields (FieldValue.delete()) when a
// fee reverts to unpaid, on both the createFee (POST /fees — the path the
// Fees page's Collect/Revert flow actually uses) and updateFee (PUT)
// paths.
import { FieldValue } from "firebase-admin/firestore";
import { FeesService } from "@/services/fees.service";

const DELETE = FieldValue.delete();

const priorPaidDoc = {
  id: "fee_student-ayaan_nov2026",
  tenantId: "tenant-alpha",
  studentId: "student-ayaan",
  studentName: "Ayaan Shah",
  rollNumber: 5,
  classGrade: "Class 1",
  section: "A",
  feeMonth: "November 2026",
  amount: 5000,
  amountDue: 0,
  amountPaid: 5000,
  status: "paid",
  receiptNumber: "RCP-202611-XQ7TXG",
  paidAt: "2026-11-20T10:00:00.000Z",
  paymentMethod: "Cash",
};

describe("FeesService receipt clearing — N33", () => {
  let mockFeesRepo: any;
  let mockLedgerService: any;
  let savedDoc: any;
  let updatedPayload: any;

  beforeEach(() => {
    savedDoc = undefined;
    updatedPayload = undefined;
    mockFeesRepo = {
      // T11: createFee's duplicate-prune read goes through the
      // repository now; these fixtures carry no same-month duplicates
      // for the student under test.
      findByTenantAndStudent: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (doc: any) => {
        savedDoc = doc;
        return { id: doc.id, ...doc };
      }),
      findById: jest.fn().mockImplementation(async () => ({ ...priorPaidDoc })),
      update: jest.fn().mockImplementation(async (_id: string, payload: any) => {
        updatedPayload = payload;
      }),
    };
    mockLedgerService = { createEntry: jest.fn().mockResolvedValue("ledger-entry-1") };
  });

  test("createFee: reverting a paid fee to Pending deletes the stored receipt (the live Ayaan flow)", async () => {
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    // The Fees page sends exactly this when the status dropdown is set
    // back to Pending and Save is pressed (amountPaid is still sent as
    // the fee amount; createFee forces it to 0 for an unpaid fee).
    await service.createFee(
      {
        studentId: "student-ayaan",
        studentName: "Ayaan Shah",
        rollNumber: 5,
        classGrade: "Class 1",
        section: "A",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "pending",
        paymentMethod: "Cash",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(mockFeesRepo.save).toHaveBeenCalledTimes(1);
    expect(savedDoc.status).toBe("pending");
    expect(savedDoc.amountPaid).toBe(0);
    // The stored receipt must be explicitly deleted, not left behind as
    // `undefined` (which Firestore silently ignores on a merge-update).
    expect(savedDoc.receiptNumber).toEqual(DELETE);
    expect(savedDoc.paidAt).toEqual(DELETE);
  });

  test("createFee: collecting a fee still issues a receipt", async () => {
    mockFeesRepo.findById.mockImplementation(async () => null);
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.createFee(
      {
        studentId: "student-ayaan",
        studentName: "Ayaan Shah",
        rollNumber: 5,
        classGrade: "Class 1",
        section: "A",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "paid",
        paymentMethod: "Cash",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(savedDoc.status).toBe("paid");
    expect(typeof savedDoc.receiptNumber).toBe("string");
    expect(savedDoc.receiptNumber).toMatch(/^RCP-202611-/);
    expect(savedDoc.paidAt).toBeDefined();
  });

  // Receipt-preserve (29 Dec 2026): the Fees page never sends
  // receiptNumber, so a paid re-save used to mint a fresh random receipt
  // and overwrite the canonical doc (live: Ahmed Shah's November receipt
  // changed after a re-save). A receipt already issued must not change.
  test("createFee: paid re-save without a client receipt preserves the prior receipt and paidAt", async () => {
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.createFee(
      {
        studentId: "student-ayaan",
        studentName: "Ayaan Shah",
        rollNumber: 5,
        classGrade: "Class 1",
        section: "A",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "paid",
        paymentMethod: "Cash",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(savedDoc.receiptNumber).toBe("RCP-202611-XQ7TXG");
    expect(savedDoc.paidAt).toBe("2026-11-20T10:00:00.000Z");
  });

  test("createFee: an explicit client receipt still wins over the prior receipt", async () => {
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.createFee(
      {
        studentId: "student-ayaan",
        studentName: "Ayaan Shah",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "paid",
        paymentMethod: "Cash",
        receiptNumber: "RCP-202611-CLIENT1",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(savedDoc.receiptNumber).toBe("RCP-202611-CLIENT1");
  });

  test("createFee: receipt on a same-month legacy duplicate is preserved when the canonical doc has none", async () => {
    mockFeesRepo.findById.mockImplementation(async () => null);
    mockFeesRepo.findByTenantAndStudent.mockResolvedValue([
      { ...priorPaidDoc, id: "legacy-doc-1", receiptNumber: "RCP-202611-LEGACY1" },
    ]);
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.createFee(
      {
        studentId: "student-ayaan",
        studentName: "Ayaan Shah",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "paid",
        paymentMethod: "Cash",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(savedDoc.receiptNumber).toBe("RCP-202611-LEGACY1");
  });

  test("createFee: a brand-new pending fee carries no receipt keys at all (no delete sentinel on a set)", async () => {
    mockFeesRepo.findById.mockImplementation(async () => null);
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.createFee(
      {
        studentId: "student-new",
        studentName: "New Student",
        feeMonth: "November 2026",
        amount: 5000,
        amountPaid: 5000,
        status: "pending",
        paymentMethod: "Cash",
      } as any,
      "tenant-alpha",
      "user-admin"
    );

    expect(savedDoc.status).toBe("pending");
    expect("receiptNumber" in savedDoc).toBe(false);
    expect("paidAt" in savedDoc).toBe(false);
  });

  test("updateFee: reverting a paid fee to Pending deletes the stored receipt", async () => {
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.updateFee(
      "tenant-alpha",
      "fee_student-ayaan_nov2026",
      { status: "pending", amountPaid: 0 } as any,
      "user-admin"
    );

    expect(mockFeesRepo.update).toHaveBeenCalledTimes(1);
    expect(updatedPayload.receiptNumber).toEqual(DELETE);
    expect(updatedPayload.paidAt).toEqual(DELETE);
  });

  test("updateFee: a paid update keeps its receipt", async () => {
    const service = new FeesService(mockFeesRepo, mockLedgerService);

    await service.updateFee(
      "tenant-alpha",
      "fee_student-ayaan_nov2026",
      { status: "paid", amountPaid: 5000, receiptNumber: "RCP-202611-NEW123" } as any,
      "user-admin"
    );

    expect(updatedPayload.receiptNumber).toBe("RCP-202611-NEW123");
    expect(updatedPayload.paidAt).not.toEqual(DELETE);
  });
});
