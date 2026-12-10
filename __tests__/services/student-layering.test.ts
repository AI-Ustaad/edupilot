// __tests__/services/student-layering.test.ts
// T11 remainder (d): StudentService must reach Firestore only through
// repositories — FeesRepository.create + SectionRepository.ensureSection
// on create, per-collection updateByStudent on update, and a
// CascadeStore on delete — never via a repository `.db` or adminDb.
import { StudentService } from "@/services/StudentService";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock("@/lib/cache", () => ({
  invalidateCache: jest.fn().mockResolvedValue(undefined),
}));

const TENANT = "tenant-a";

function studentDoc() {
  return {
    id: "stu-1",
    tenantId: TENANT,
    fullName: "Original Student",
    rollNumber: "10",
    classGrade: "Grade 4",
    section: "A",
    guardianName: "Original Guardian",
    guardianEmail: "guardian@school.edu.pk",
    status: "active",
  };
}

describe("T11 student layering — StudentService via repositories only", () => {
  it("create() provisions the initial fee and ensures the section via repositories", async () => {
    const createdFees: any[] = [];
    const ensuredSections: any[] = [];
    const mockFeesRepo: any = {
      create: jest.fn(async (fee: any) => {
        createdFees.push({ ...fee, id: "fee-1" });
        return "fee-1";
      }),
    };
    const mockSectionRepo: any = {
      ensureSection: jest.fn(async (tId: string, classGrade: string, sectionName: string) => {
        ensuredSections.push({ tenantId: tId, classGrade, sectionName });
        return "sec-1";
      }),
    };
    const mockRepo: any = {
      findByRollNumber: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockImplementation(async (doc: any) => ({ ...doc, id: "stu-1" })),
    };
    const service = new StudentService(mockRepo, undefined, {
      fees: mockFeesRepo,
      sections: mockSectionRepo,
    });

    const created = await service.create(
      {
        fullName: "John Alexander",
        rollNumber: "101",
        classGrade: "Grade 5",
        section: "A",
        guardianName: "Alexander Senior",
        guardianEmail: "guardian@school.edu.pk",
        monthlyFee: 6500,
      },
      TENANT,
      "user-1"
    );

    expect(created).toBeDefined();
    expect(mockFeesRepo.create).toHaveBeenCalledTimes(1);
    // The mapper normalises "Grade 5" to the canonical "Class 5" label
    // before the fee is provisioned and the section ensured.
    expect(createdFees[0]).toEqual(
      expect.objectContaining({
        studentId: "stu-1",
        studentName: "John Alexander",
        amount: 6500,
        amountPaid: 0,
        status: "Pending",
        classGrade: "Class 5",
        section: "A",
      })
    );
    expect(mockSectionRepo.ensureSection).toHaveBeenCalledWith(TENANT, "Class 5", "A", "user-1");
    expect(ensuredSections).toEqual([{ tenantId: TENANT, classGrade: "Class 5", sectionName: "A" }]);
  });

  it("update() cascades with the exact per-collection patch shapes", async () => {
    const store: Record<string, any[]> = {
      fees: [{ id: "fee-1", tenantId: TENANT, studentId: "stu-1", studentName: "Original Student", classGrade: "Grade 4", rollNumber: 10 }],
      attendance: [{ id: "att-1", tenantId: TENANT, studentId: "stu-1", studentName: "Original Student", classGrade: "Grade 4", section: "A", rollNumber: "10" }],
      marks: [{ id: "mark-1", tenantId: TENANT, studentId: "stu-1", studentName: "Original Student", classGrade: "Grade 4", section: "A", rollNumber: "10" }],
      invoices: [{ id: "inv-1", tenantId: TENANT, studentId: "stu-1", studentName: "Original Student", classGrade: "Grade 4" }],
    };
    const makeCascadeRepo = (collection: string) => ({
      // `create` is part of the fees deps Pick; unused by the cascade
      // mocks for the other collections but harmless there.
      create: jest.fn(),
      updateByStudent: jest.fn(async (tId: string, sId: string, patch: any) => {
        let n = 0;
        for (const doc of store[collection]) {
          if (doc.tenantId === tId && doc.studentId === sId) {
            Object.assign(doc, patch);
            n += 1;
          }
        }
        return n;
      }),
    });
    const feesRepo = makeCascadeRepo("fees");
    const attendanceRepo = makeCascadeRepo("attendance");
    const marksRepo = makeCascadeRepo("marks");
    const invoicesRepo = makeCascadeRepo("invoices");
    const doc = studentDoc();
    const mockRepo: any = {
      findById: jest.fn(async () => ({ ...doc })),
      findByRollNumber: jest.fn().mockResolvedValue(null),
      update: jest.fn(async (id: string, updates: any) => {
        Object.assign(doc, updates);
      }),
    };
    const service = new StudentService(mockRepo, undefined, {
      fees: feesRepo,
      attendance: attendanceRepo,
      marks: marksRepo,
      invoices: invoicesRepo,
    });

    const updated = await service.update(
      TENANT,
      "stu-1",
      {
        fullName: "Updated Student Ahmed",
        rollNumber: "99",
        classGrade: "Grade 5",
        section: "B",
        guardianName: "Updated Guardian",
      },
      "user-1"
    );

    expect(updated).toBeDefined();
    // Fees: numeric rollNumber, no section.
    expect(feesRepo.updateByStudent).toHaveBeenCalledWith(TENANT, "stu-1", {
      updatedAt: expect.any(String),
      studentName: "Updated Student Ahmed",
      rollNumber: 99,
      classGrade: "Grade 5",
    });
    expect(store.fees[0]).toEqual(
      expect.objectContaining({ studentName: "Updated Student Ahmed", rollNumber: 99, classGrade: "Grade 5" })
    );
    expect(store.fees[0]).not.toHaveProperty("section");
    // Attendance / marks: raw rollNumber (string) plus section.
    for (const repo of [attendanceRepo, marksRepo]) {
      expect(repo.updateByStudent).toHaveBeenCalledWith(TENANT, "stu-1", {
        updatedAt: expect.any(String),
        studentName: "Updated Student Ahmed",
        rollNumber: "99",
        classGrade: "Grade 5",
        section: "B",
      });
    }
    expect(store.attendance[0]).toEqual(
      expect.objectContaining({ studentName: "Updated Student Ahmed", rollNumber: "99", section: "B" })
    );
    expect(store.marks[0]).toEqual(
      expect.objectContaining({ studentName: "Updated Student Ahmed", rollNumber: "99", section: "B" })
    );
    // Invoices: name + class only, no rollNumber, no section.
    expect(invoicesRepo.updateByStudent).toHaveBeenCalledWith(TENANT, "stu-1", {
      updatedAt: expect.any(String),
      studentName: "Updated Student Ahmed",
      classGrade: "Grade 5",
    });
    expect(store.invoices[0]).not.toHaveProperty("rollNumber");
    expect(store.invoices[0]).not.toHaveProperty("section");
  });

  it("delete() cascades through the injected CascadeStore (real cascade, fake store)", async () => {
    const store: Record<string, Map<string, any>> = {
      fees: new Map([
        ["f-own", { tenantId: TENANT, studentId: "stu-1" }],
        ["f-other", { tenantId: TENANT, studentId: "stu-2" }],
      ]),
      invoices: new Map([["i-own", { tenantId: TENANT, studentId: "stu-1" }]]),
      attendance: new Map([["a-own", { tenantId: TENANT, studentId: "stu-1" }]]),
      marks: new Map([["m-own", { tenantId: TENANT, studentId: "stu-1" }]]),
      behavior_logs: new Map([["b-own", { tenantId: TENANT, studentId: "stu-1" }]]),
      leave_requests: new Map([["l-own", { tenantId: TENANT, studentId: "stu-1" }]]),
      sections: new Map(),
      // Guardian link: parent docs carry studentIds: string[] — the
      // cascade unlinks the student and deletes the parent only when
      // no child remains. (The student row itself is gone already —
      // repository.delete ran first — so the cascade never touches it.)
      parents: new Map([
        ["p-1", { tenantId: TENANT, studentIds: ["stu-1"] }],
        ["p-2", { tenantId: TENANT, studentIds: ["stu-1", "stu-2"] }],
      ]),
    };
    const fakeStore: any = {
      listByTenant: jest.fn(async (collection: string, tenantId: string) =>
        Array.from(store[collection]?.entries() ?? [])
          .filter(([, data]) => (data as any).tenantId === tenantId)
          .map(([id, data]) => ({ id, data: { ...(data as any) } }))
      ),
      deleteDoc: jest.fn(async (collection: string, id: string) => {
        store[collection]?.delete(id);
      }),
      updateDoc: jest.fn(async (collection: string, id: string, patch: any) => {
        const cur = store[collection]?.get(id);
        if (cur) Object.assign(cur, patch);
      }),
    };
    const mockRepo: any = {
      delete: jest.fn(async () => undefined),
    };
    const service = new StudentService(mockRepo, undefined, { cascadeStore: fakeStore });

    await service.delete(TENANT, "stu-1", "user-1");

    expect(mockRepo.delete).toHaveBeenCalledWith("stu-1", TENANT);
    expect(fakeStore.listByTenant).toHaveBeenCalledWith("fees", TENANT);
    expect(store.fees.has("f-own")).toBe(false);
    expect(store.fees.has("f-other")).toBe(true);
    expect(store.invoices.has("i-own")).toBe(false);
    expect(store.attendance.has("a-own")).toBe(false);
    expect(store.marks.has("m-own")).toBe(false);
    expect(store.behavior_logs.has("b-own")).toBe(false);
    expect(store.leave_requests.has("l-own")).toBe(false);
    // The parent linked only to this student is deleted; the parent
    // shared with a sibling is unlinked but kept.
    expect(store.parents.has("p-1")).toBe(false);
    expect(store.parents.has("p-2")).toBe(true);
    expect(store.parents.get("p-2")).toEqual(expect.objectContaining({ studentIds: ["stu-2"] }));
  });
});
