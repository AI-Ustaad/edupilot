// __tests__/repositories/base-repository-update-by-student.test.ts
// T11 remainder (d): BaseRepository.updateByStudent — the one
// batch-write helper for the per-student cascades — against a real
// (in-memory) Firestore.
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

describe("T11 BaseRepository.updateByStudent", () => {
  beforeEach(() => {
    getDb().clear();
  });

  it("updates every doc of the tenant+student, counts them, and leaves other rows alone", async () => {
    const db = getDb();
    await db.collection("fees").doc("f1").set({ tenantId: "t1", studentId: "s1", studentName: "Old", status: "Pending" });
    await db.collection("fees").doc("f2").set({ tenantId: "t1", studentId: "s1", studentName: "Old", status: "Pending" });
    await db.collection("fees").doc("f3").set({ tenantId: "t1", studentId: "s2", studentName: "Old", status: "Pending" });
    await db.collection("fees").doc("f4").set({ tenantId: "t2", studentId: "s1", studentName: "Old", status: "Pending" });

    const repo = new FeesRepository();
    const updated = await repo.updateByStudent("t1", "s1", { studentName: "New", status: "Paid" });

    expect(updated).toBe(2);
    expect((await db.collection("fees").doc("f1").get()).data()).toEqual(
      expect.objectContaining({ studentName: "New", status: "Paid" })
    );
    expect((await db.collection("fees").doc("f2").get()).data()).toEqual(
      expect.objectContaining({ studentName: "New", status: "Paid" })
    );
    expect((await db.collection("fees").doc("f3").get()).data()).toEqual(
      expect.objectContaining({ studentName: "Old" })
    );
    expect((await db.collection("fees").doc("f4").get()).data()).toEqual(
      expect.objectContaining({ studentName: "Old" })
    );
  });

  it("returns 0 when nothing matches", async () => {
    const repo = new FeesRepository();
    await expect(repo.updateByStudent("t1", "nobody", { status: "Paid" })).resolves.toBe(0);
  });
});
