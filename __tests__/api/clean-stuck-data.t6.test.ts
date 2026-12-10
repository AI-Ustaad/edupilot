// T6 regression: clean-stuck-data must not contain a hardcoded email, must
// be super-admin-only, and must stay disabled unless the owner explicitly
// enables admin maintenance.
import { NextRequest } from "next/server";
import { POST, runStuckDataCleanup } from "@/app/api/v1/admin/clean-stuck-data/route";
import { getSessionUser } from "@/lib/auth/auth-server";

jest.mock("@/lib/auth/auth-server", () => ({
  getSessionUser: jest.fn(),
}));

jest.mock("@/lib/firebase-admin", () => {
  const { createInMemoryFirestore } = require("@/__tests__/utils/inmemory-firestore");
  const db = createInMemoryFirestore();
  return {
    adminDb: db,
    adminAuth: {
      verifySessionCookie: jest.fn(),
      verifyIdToken: jest.fn(),
      getUserByEmail: jest.fn().mockRejectedValue(new Error("no such user")),
      deleteUser: jest.fn().mockResolvedValue(undefined),
    },
    adminStorage: {},
    dbTimestamp: "2024-01-01T00:00:00.000Z",
    __db: db,
  };
});

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

const TENANT = "tenant_t6_cleanup";
const PARENT_EMAIL = "parent.to.remove@example.com";

async function seedParentUser(): Promise<void> {
  const db = getDb();
  await db.collection("tenants").doc(TENANT).set({ id: TENANT, name: "Foo Academy", status: "active" });
  await db.collection("users").doc("user-parent-1").set({
    id: "user-parent-1",
    email: PARENT_EMAIL,
    role: "parent",
    tenantId: TENANT,
  });
}

describe("T6: runStuckDataCleanup parent step", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await seedParentUser();
  });

  it("does NOT delete any parent account when no parentEmail is given", async () => {
    await runStuckDataCleanup(TENANT);
    const snap = await getDb().collection("users").doc("user-parent-1").get();
    expect(snap.exists).toBe(true);
  });

  it("deletes only the explicitly named parent account", async () => {
    await runStuckDataCleanup(TENANT, { parentEmail: PARENT_EMAIL });
    const snap = await getDb().collection("users").doc("user-parent-1").get();
    expect(snap.exists).toBe(false);
  });
});

describe("T6: POST /api/v1/admin/clean-stuck-data gate", () => {
  const OLD_ENV = process.env.ENABLE_ADMIN_MAINTENANCE;

  beforeEach(async () => {
    jest.clearAllMocks();
    await seedParentUser();
  });

  afterEach(() => {
    if (OLD_ENV === undefined) delete process.env.ENABLE_ADMIN_MAINTENANCE;
    else process.env.ENABLE_ADMIN_MAINTENANCE = OLD_ENV;
  });

  function postAs(role: string): Promise<Response> {
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "admin-1",
      email: "admin@fooacademy.edu",
      role,
      tenantId: TENANT,
    });
    const req = new NextRequest("http://localhost/api/v1/admin/clean-stuck-data", {
      method: "POST",
      body: JSON.stringify({ parentEmail: PARENT_EMAIL }),
    });
    return POST(req) as unknown as Promise<Response>;
  }

  it("403 for a school admin even when maintenance is enabled", async () => {
    process.env.ENABLE_ADMIN_MAINTENANCE = "true";
    const res = await postAs("admin");
    expect(res.status).toBe(403);
    const snap = await getDb().collection("users").doc("user-parent-1").get();
    expect(snap.exists).toBe(true);
  });

  it("403 for a super admin when maintenance is not enabled", async () => {
    delete process.env.ENABLE_ADMIN_MAINTENANCE;
    const res = await postAs("superAdmin");
    expect(res.status).toBe(403);
    const snap = await getDb().collection("users").doc("user-parent-1").get();
    expect(snap.exists).toBe(true);
  });

  it("200 for a super admin when maintenance is enabled, and the named parent is removed", async () => {
    process.env.ENABLE_ADMIN_MAINTENANCE = "true";
    const res = await postAs("superAdmin");
    expect(res.status).toBe(200);
    const snap = await getDb().collection("users").doc("user-parent-1").get();
    expect(snap.exists).toBe(false);
  });
});
