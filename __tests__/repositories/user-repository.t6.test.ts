// T6 regression: UserRepository.findAllByTenant must not special-case any
// single email — a read must never fake (or write) a "last login = now".
import { UserRepository } from "@/repositories/user.repository";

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

// The email that used to be special-cased in the repository. It appears
// here only as a regression fixture so the removed branch can never return
// silently; it must not appear in non-test source (see the T6 guard grep).
const FORMERLY_SPECIAL_EMAIL = "sindhu.sgd143@gmail.com";

describe("T6: UserRepository.findAllByTenant lastLogin", () => {
  it("does not fake lastLogin=now (or write it) for a non-current user", async () => {
    const db = getDb();
    const storedLogin = "2026-01-01T00:00:00.000Z";
    await db.collection("users").doc("user-other").set({
      id: "user-other",
      email: FORMERLY_SPECIAL_EMAIL,
      role: "admin",
      tenantId: "tenant_t6",
      lastLogin: storedLogin,
      lastLoginAt: storedLogin,
      createdAt: storedLogin,
    });
    await db.collection("users").doc("user-current").set({
      id: "user-current",
      email: "current@fooacademy.edu",
      role: "admin",
      tenantId: "tenant_t6",
      lastLogin: storedLogin,
      lastLoginAt: storedLogin,
      createdAt: storedLogin,
    });

    const repo = new UserRepository();
    const users = await repo.findAllByTenant("tenant_t6", { uid: "user-current", email: "current@fooacademy.edu" } as any);
    const other = users.find((u: any) => u.uid === "user-other");
    expect(other).toBeDefined();
    expect(other!.lastLogin).toBe(storedLogin);

    const stored = await db.collection("users").doc("user-other").get();
    expect(stored.data().lastLogin).toBe(storedLogin);
  });
});
