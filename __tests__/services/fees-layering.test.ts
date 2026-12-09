// __tests__/services/fees-layering.test.ts
// T11 remainder (a): FeesService must reach Firestore only through
// FeesRepository / StudentRepository — listRawByTenant, applyBatch and
// findByTenantAndStudent — never via a repository `.db` or adminDb.
import { FeesService } from "@/services/fees.service";

function makeStore(initialFees: any[], students: any[]) {
  const docsStore = new Map<string, any>(initialFees.map((f) => [f.id, { ...f }]));
  const feesRepo: any = {
    listRawByTenant: jest.fn(async () => Array.from(docsStore.values())),
    findByTenantAndStudent: jest.fn(async (_tenantId: string, studentId: string) =>
      Array.from(docsStore.values()).filter((f: any) => f.studentId === studentId)
    ),
    applyBatch: jest.fn(async (_tenantId: string, ops: any[]) => {
      for (const op of ops) {
        if (op.op === "delete") docsStore.delete(op.id);
        else if (op.op === "update") docsStore.set(op.id, { ...docsStore.get(op.id), ...op.data });
        else if (op.op === "set") docsStore.set(op.id, { ...op.data });
      }
    }),
    delete: jest.fn(async (id: string) => {
      docsStore.delete(id);
    }),
    findAll: jest.fn(async () => Array.from(docsStore.values())),
    findByStudent: jest.fn(async (_tenantId: string, studentId: string) =>
      Array.from(docsStore.values()).filter((f: any) => f.studentId === studentId)
    ),
    findById: jest.fn(async (id: string) => docsStore.get(id) || null),
    save: jest.fn(async (doc: any) => {
      docsStore.set(doc.id, { ...doc });
      return { ...doc };
    }),
    update: jest.fn(async (id: string, data: any) => {
      docsStore.set(id, { ...docsStore.get(id), ...data });
    }),
  };
  const studentRepo: any = {
    listRawByTenant: jest.fn(async () => students),
  };
  return { docsStore, feesRepo, studentRepo };
}

const STUDENTS = [
  { id: "s1", fullName: "Student One", rollNumber: 1, classGrade: "Class 1", section: "A", status: "active", monthlyFee: 5000 },
  { id: "s2", fullName: "Student Two", rollNumber: 2, classGrade: "Class 1", section: "B", status: "active", monthlyFee: 5000 },
];

describe("T11 fees layering — FeesService via repositories only", () => {
  it("reconcile reads via listRawByTenant and writes via applyBatch (dup pruned, paid kept, heal applied)", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 10, 19));
    try {
      const { docsStore, feesRepo, studentRepo } = makeStore(
        [
          {
            id: "fee_s1_nov2026", studentId: "s1", studentName: "Student One", rollNumber: 1,
            classGrade: "Class 1", section: "A", feeMonth: "November 2026",
            amount: 5000, amountPaid: 5000, amountDue: 0, status: "paid",
            receiptNumber: "RCP-202611-1", paidAt: "2026-11-18T10:00:00.000Z",
          },
          {
            id: "fee_s1_dup", studentId: "s1", studentName: "Student One", rollNumber: 1,
            classGrade: "Class 1", section: "A", feeMonth: "November",
            amount: 5000, amountPaid: 0, amountDue: 5000, status: "Pending",
          },
          {
            id: "fee_s2_nov2026", studentId: "s2", studentName: "Student Two", rollNumber: 2,
            classGrade: "Class 1", section: "A", feeMonth: "November 2026",
            amount: 5000, amountPaid: 0, amountDue: 5000, status: "Pending",
          },
        ],
        STUDENTS
      );
      const service = new FeesService(feesRepo, { createEntry: jest.fn() } as any, studentRepo);

      const result = await service.listFees("tenant-a", { month: "November 2026" }, 1, 100);

      expect(result.total).toBe(2);
      const paid = result.data.find((f) => (f as any).studentId === "s1");
      expect(paid?.status).toBe("paid");
      expect((paid as any)?.receiptNumber).toBe("RCP-202611-1");
      // The stale duplicate is gone from the store.
      expect(docsStore.has("fee_s1_dup")).toBe(false);
      // The s2 record was healed to the roster section (B, not A).
      expect(docsStore.get("fee_s2_nov2026").section).toBe("B");
      // Reads went through the repositories; no doc-ref access happened.
      expect(feesRepo.listRawByTenant).toHaveBeenCalledWith("tenant-a");
      expect(studentRepo.listRawByTenant).toHaveBeenCalledWith("tenant-a");
      expect(feesRepo.applyBatch).toHaveBeenCalledWith(
        "tenant-a",
        expect.arrayContaining([expect.objectContaining({ op: "delete", id: "fee_s1_dup" })])
      );
      expect(feesRepo).not.toHaveProperty("db");
      expect(studentRepo).not.toHaveProperty("db");
    } finally {
      jest.useRealTimers();
    }
  });

  it("createFee prunes a same-month duplicate via findByTenantAndStudent + delete, keeps other months", async () => {
    const { docsStore, feesRepo, studentRepo } = makeStore(
      [
        {
          id: "fee_s1_oct2026", studentId: "s1", studentName: "Student One", rollNumber: 1,
          classGrade: "Class 1", section: "A", feeMonth: "October 2026",
          amount: 5000, amountPaid: 5000, amountDue: 0, status: "paid",
        },
        {
          id: "fee_s1_legacy_nov", studentId: "s1", studentName: "Student One", rollNumber: 1,
          classGrade: "Class 1", section: "A", feeMonth: "November",
          amount: 5000, amountPaid: 0, amountDue: 5000, status: "Pending",
        },
      ],
      STUDENTS
    );
    const service = new FeesService(feesRepo, { createEntry: jest.fn() } as any, studentRepo);

    const created = await service.createFee(
      {
        studentId: "s1",
        studentName: "Student One",
        classGrade: "Class 1",
        section: "A",
        feeMonth: "November 2026",
        amountPaid: 5000,
        status: "paid",
        paymentMethod: "Cash",
      } as any,
      "tenant-a",
      "admin-1"
    );

    expect(created.id).toBe("fee_s1_nov2026");
    expect(feesRepo.findByTenantAndStudent).toHaveBeenCalledWith("tenant-a", "s1");
    expect(feesRepo.delete).toHaveBeenCalledWith("fee_s1_legacy_nov", "tenant-a");
    expect(feesRepo.delete).not.toHaveBeenCalledWith("fee_s1_oct2026", expect.anything());
    expect(docsStore.has("fee_s1_oct2026")).toBe(true);
    expect(docsStore.has("fee_s1_legacy_nov")).toBe(false);
  });
});
