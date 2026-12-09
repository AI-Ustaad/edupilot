// __tests__/repositories/configuration-t11.test.ts
// T11 remainder (b): the new repository writes ConfigurationService now
// relies on — ConfigurationRepository.addHistoryEntries,
// TenantRepository.updateProfile, FeeStructureRepository.ensureFeeHead,
// ExamTermRepository.ensureExamTerm, SectionRepository.listRawByTenant /
// ensureSection — against a real (in-memory) Firestore.
import { ConfigurationRepository } from "@/repositories/configuration.repository";
import { TenantRepository } from "@/repositories/tenant.repository";
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";
import { ExamTermRepository } from "@/repositories/exam-term.repository";
import { SectionRepository } from "@/repositories/section.repository";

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

describe("T11 configuration repositories", () => {
  beforeEach(() => {
    getDb().clear();
  });

  it("addHistoryEntries writes the canonical entries under the history subcollection", async () => {
    const repo = new ConfigurationRepository();
    await repo.addHistoryEntries("t1", [
      { id: "v_5_t1", versionNumber: 5, reason: "v5", createdBy: "system", createdAt: "2026-11-15T09:00:00.000Z" },
      { id: "v_4_t1", versionNumber: 4, reason: "v4", createdBy: "system", createdAt: "2026-11-12T14:30:00.000Z" },
    ]);

    const snap = await getDb()
      .collection("tenants").doc("t1").collection("settings").doc("config").collection("history")
      .get();
    expect(snap.docs.map((d: any) => d.id).sort()).toEqual(["v_4_t1", "v_5_t1"]);
    const v5 = snap.docs.find((d: any) => d.id === "v_5_t1").data();
    expect(v5.versionNumber).toBe(5);
    expect(v5.version.number).toBe(5);
    expect(v5.reason).toBe("v5");
    await repo.addHistoryEntries("t1", []);
  });

  it("updateProfile merge-updates the tenant doc without dropping other fields", async () => {
    const db = getDb();
    await db.collection("tenants").doc("t1").set({ name: "Old", currency: "USD", keep: "yes" });
    await new TenantRepository().updateProfile("t1", { name: "New", currency: "PKR" });
    const data = (await db.collection("tenants").doc("t1").get()).data();
    expect(data).toEqual(expect.objectContaining({ name: "New", currency: "PKR", keep: "yes" }));
  });

  it("ensureFeeHead creates a head once and is a no-op on the second call", async () => {
    const repo = new FeeStructureRepository();
    await repo.ensureFeeHead("t1", "Tuition Fee", "PKR");
    await repo.ensureFeeHead("t1", "Tuition Fee", "PKR");
    await repo.ensureFeeHead("t1", "Admission Fee", "PKR");
    // Read the raw collection: getFeeStructures filters deleted == false
    // and these rows carry no `deleted` field (same as the old inline
    // add), so the raw read is the assertion that matters here.
    const snap = await getDb().collection("fee_structures").where("tenantId", "==", "t1").get();
    expect(snap.docs.map((d: any) => d.data().name).sort()).toEqual(["Admission Fee", "Tuition Fee"]);
    expect(snap.docs[0].data().amount).toBe(5000);
  });

  it("ensureExamTerm creates a term once and is a no-op on the second call", async () => {
    const repo = new ExamTermRepository();
    await repo.ensureExamTerm("t1", "Mid-Term", "ay-2026");
    await repo.ensureExamTerm("t1", "Mid-Term", "ay-2026");
    await repo.ensureExamTerm("t1", "Final Term", "ay-2026");
    const snap = await getDb().collection("exam_terms").where("tenantId", "==", "t1").get();
    expect(snap.docs.map((d: any) => d.data().name).sort()).toEqual(["Final Term", "Mid-Term"]);
    expect(snap.docs[0].data().academicYearId).toBe("ay-2026");
  });

  it("listRawByTenant returns all section rows; ensureSection creates a missing row only", async () => {
    const db = getDb();
    await db.collection("sections").doc("s1").set({ tenantId: "t1", classGrade: "Class 1", sectionName: "A", deleted: false });
    await db.collection("sections").doc("s2").set({ tenantId: "t1", classGrade: "Class 1", sectionName: "B", deleted: true });
    const repo = new SectionRepository();
    const rows = await repo.listRawByTenant("t1");
    expect(rows.map((r) => r.id).sort()).toEqual(["s1", "s2"]);

    await repo.ensureSection("t1", "Class 1", "A", "u1");
    await repo.ensureSection("t1", "Class 2", "A", "u1");
    const after = await repo.listRawByTenant("t1");
    expect(after.filter((r) => r.classGrade === "Class 2")).toHaveLength(1);
    expect(after.filter((r) => r.classGrade === "Class 1")).toHaveLength(2);
  });
});
