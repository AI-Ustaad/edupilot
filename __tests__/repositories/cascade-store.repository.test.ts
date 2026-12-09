// __tests__/repositories/cascade-store.repository.test.ts
// T11 remainder (c): FirestoreCascadeStore — the Firestore adapter for
// the CascadeStore interface — against a real (in-memory) Firestore.
import { FirestoreCascadeStore } from "@/repositories/cascade-store.repository";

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

describe("T11 FirestoreCascadeStore", () => {
  beforeEach(() => {
    getDb().clear();
  });

  it("listByTenant scopes to the tenant; deleteDoc/updateDoc act on the doc", async () => {
    const db = getDb();
    await db.collection("fees").doc("f1").set({ tenantId: "t1", studentId: "s1" });
    await db.collection("fees").doc("f2").set({ tenantId: "t2", studentId: "s1" });

    const store = new FirestoreCascadeStore();
    const docs = await store.listByTenant("fees", "t1");
    expect(docs.map((d) => d.id)).toEqual(["f1"]);
    expect(docs[0].data).toEqual(expect.objectContaining({ studentId: "s1" }));

    await store.updateDoc("fees", "f1", { status: "paid" });
    expect((await db.collection("fees").doc("f1").get()).data()).toEqual(
      expect.objectContaining({ status: "paid" })
    );

    await store.deleteDoc("fees", "f1");
    expect((await db.collection("fees").doc("f1").get()).exists).toBe(false);
    expect((await db.collection("fees").doc("f2").get()).exists).toBe(true);
  });
});
