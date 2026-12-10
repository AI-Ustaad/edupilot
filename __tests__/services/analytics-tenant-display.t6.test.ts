// T6 regression: AnalyticsService names the tenant from its own data.
import { AnalyticsService } from "@/services/analytics.service";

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

describe("T6: AnalyticsService tenant name", () => {
  it("a tenant named Foo Academy is reported as Foo Academy, never Sahiwal", async () => {
    const db = getDb();
    await db.collection("tenants").doc("tenant_foo_academy").set({
      id: "tenant_foo_academy",
      name: "Foo Academy",
      status: "active",
    });
    await db.collection("students").doc("student_1").set({
      id: "student_1",
      tenantId: "tenant_foo_academy",
      fullName: "Student 1",
      classGrade: "Class 1",
      section: "A",
      status: "active",
    });
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics("tenant_foo_academy");
    expect(data.name).toBe("Foo Academy");
    expect(JSON.stringify(data)).not.toMatch(/sahiwal/i);
  });

  it("a tenant with no tenant document falls back to the neutral name", async () => {
    const service = new AnalyticsService();
    const data = await service.getTenantAnalytics("tenant_no_doc_xyz");
    expect(data.name).toBe("Your School");
    expect(JSON.stringify(data)).not.toMatch(/sahiwal/i);
  });
});
