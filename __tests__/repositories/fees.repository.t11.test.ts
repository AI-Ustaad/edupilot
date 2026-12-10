// __tests__/repositories/fees.repository.t11.test.ts
// T11 remainder (a): FeesRepository listRawByTenant /
// findByTenantAndStudent / applyBatch against a real (in-memory)
// Firestore — the methods FeesService now relies on instead of adminDb.
import { FeesRepository } from "@/repositories/fees.repository";

jest.mock("@/lib/firebase-admin", () => {
  const { createInMemoryFirestore } = require("@/__tests__/utils/inmemory-firestore");
  const db = createInMemoryFirestore();
  return {
    adminDb: db,
    adminAuth: { verifyIdToken: jest.fn(), getUser: jest.fn() },
    adminStorage: {},
    dbTimestamp: "2024-01-01T00:00:00.000Z",
    __db: db,
  };
});

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

describe("T11 FeesRepository batch/raw reads", () => {
  beforeEach(() => {
    getDb().clear();
  });

  it("listRawByTenant returns only the tenant's fees; findByTenantAndStudent scopes to the student", async () => {
    const db = getDb();
    await db.collection("fees").doc("fee_a1").set({ tenantId: "t1", studentId: "s1", feeMonth: "November 2026", amount: 5000 });
    await db.collection("fees").doc("fee_a2").set({ tenantId: "t1", studentId: "s2", feeMonth: "November 2026", amount: 5000 });
    await db.collection("fees").doc("fee_b1").set({ tenantId: "t2", studentId: "s1", feeMonth: "November 2026", amount: 5000 });

    const repo = new FeesRepository();
    const all = await repo.listRawByTenant("t1");
    expect(all.map((d) => d.id).sort()).toEqual(["fee_a1", "fee_a2"]);

    const mine = await repo.findByTenantAndStudent("t1", "s1");
    expect(mine.map((d) => d.id)).toEqual(["fee_a1"]);
    expect(await repo.findByTenantAndStudent("t1", "nobody")).toEqual([]);
  });

  it("applyBatch applies set/update/delete ops in order in one commit", async () => {
    const db = getDb();
    await db.collection("fees").doc("fee_keep").set({ tenantId: "t1", studentId: "s1", amount: 0, status: "Pending" });
    await db.collection("fees").doc("fee_gone").set({ tenantId: "t1", studentId: "s1", amount: 5000, status: "Pending" });

    const repo = new FeesRepository();
    await repo.applyBatch("t1", [
      { op: "update", id: "fee_keep", data: { amount: 5000, amountDue: 5000 } },
      { op: "delete", id: "fee_gone" },
      { op: "set", id: "fee_new", data: { studentId: "s2", feeMonth: "November 2026", amount: 5000, status: "Pending" } },
    ]);

    const after = await repo.listRawByTenant("t1");
    expect(after.map((d) => d.id).sort()).toEqual(["fee_keep", "fee_new"]);
    expect((after.find((d) => d.id === "fee_keep") as any).amount).toBe(5000);
    expect((after.find((d) => d.id === "fee_new") as any).tenantId).toBe("t1");
    // No-op batch is a no-op, not an error.
    await repo.applyBatch("t1", []);
  });
});
