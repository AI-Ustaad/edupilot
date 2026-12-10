// __tests__/services/staff-layering.test.ts
// T11 remainder (c): StaffService must reach Firestore only through
// repositories — SectionRepository / UserRepository for the teacher
// cascade, and a CascadeStore for the delete cascade — never via a
// repository `.db` or adminDb.
import { StaffService } from "@/services/StaffService";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock("@/lib/cache", () => ({
  invalidateCache: jest.fn().mockResolvedValue(undefined),
}));

const TENANT = "tenant-a";

function staffDoc() {
  return {
    id: "stf-1",
    tenantId: TENANT,
    personal: { fullName: "Sarah Jenkins" },
    contact: { email: "teacher.sarah@school.edu", mobile: "+92 300 1111111" },
    professional: { designation: "Teacher", department: "Science", personnelNo: "STF-001" },
    academic: { classesAssigned: ["Grade 5"], sectionAssignment: "A" },
    payroll: { basicSalary: 45000 },
    status: "active",
  };
}

describe("T11 staff layering — StaffService via repositories only", () => {
  it("update() syncs section teacher name and linked user via repository methods", async () => {
    const sections = [
      {
        id: "sec-1", tenantId: TENANT, classGrade: "Grade 5", sectionName: "A",
        classTeacherId: "stf-1", classTeacherName: "Sarah Jenkins", incharge: "Sarah Jenkins",
      },
      {
        id: "sec-2", tenantId: TENANT, classGrade: "Grade 6", sectionName: "A",
        classTeacherId: "other", classTeacherName: "Other Teacher", incharge: "Other Teacher",
      },
    ];
    const users = [
      { id: "u-1", tenantId: TENANT, staffId: "stf-1", email: "teacher.sarah@school.edu", displayName: "Sarah Jenkins", role: "teacher" },
      { id: "u-2", tenantId: TENANT, staffId: "other", email: "other@school.edu", displayName: "Other Teacher", role: "teacher" },
    ];
    const sectionRepo: any = {
      listRawByTenant: jest.fn(async (tId: string) => sections.filter((s) => s.tenantId === tId)),
      update: jest.fn(async (id: string, patch: any) => {
        const idx = sections.findIndex((s) => s.id === id);
        if (idx >= 0) sections[idx] = { ...sections[idx], ...patch };
      }),
    };
    const userRepo: any = {
      listRawByTenant: jest.fn(async (tId: string) => users.filter((u) => u.tenantId === tId)),
      update: jest.fn(async (id: string, patch: any) => {
        const idx = users.findIndex((u) => u.id === id);
        if (idx >= 0) users[idx] = { ...users[idx], ...patch };
      }),
    };
    const staffRepo: any = {
      findById: jest.fn(async () => staffDoc()),
      update: jest.fn(async () => undefined),
    };
    const service = new StaffService(staffRepo, { sections: sectionRepo, users: userRepo });

    await service.update(
      TENANT,
      "stf-1",
      {
        fullName: "Dr. Sarah Jenkins Ph.D",
        designation: "Senior Science Head",
        classesAssigned: ["Grade 5", "Grade 6"],
        sectionAssignment: "A",
        basicSalary: 65000,
      },
      "user-1"
    );

    expect(sectionRepo.listRawByTenant).toHaveBeenCalledWith(TENANT);
    expect(userRepo.listRawByTenant).toHaveBeenCalledWith(TENANT);
    // The assigned section carries the new name; the Grade 6 section is
    // now linked to this teacher too (classesAssigned links the whole
    // class, name included — pre-existing behaviour).
    expect(sections[0].classTeacherName).toBe("Dr. Sarah Jenkins Ph.D");
    expect(sections[0].incharge).toBe("Dr. Sarah Jenkins Ph.D");
    expect(sections[1].classTeacherName).toBe("Dr. Sarah Jenkins Ph.D");
    expect(sections[1].incharge).toBe("Dr. Sarah Jenkins Ph.D");
    // The Grade 6 assignment linked the teacher to the Grade 6 section.
    expect(sections[1].classTeacherId).toBe("stf-1");
    // The linked login account carries the new name; the other user is untouched.
    expect(users[0].displayName).toBe("Dr. Sarah Jenkins Ph.D");
    expect(users[1].displayName).toBe("Other Teacher");
  });

  it("delete() cascades through the injected CascadeStore (real cascade, fake store)", async () => {
    const store: Record<string, Map<string, any>> = {
      leave_requests: new Map([
        ["l-own", { tenantId: TENANT, teacherId: "stf-1" }],
        ["l-other", { tenantId: TENANT, teacherId: "stf-2" }],
      ]),
      payroll: new Map([["p-own", { tenantId: TENANT, staffId: "stf-1" }]]),
      sections: new Map([
        ["sec-1", { tenantId: TENANT, classTeacherId: "stf-1", classTeacherName: "Test Teacher", incharge: "Test Teacher" }],
      ]),
      users: new Map([["u-own", { tenantId: TENANT, staffId: "stf-1" }]]),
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
    const staffRepo: any = {
      findById: jest.fn(async () => ({
        id: "stf-1",
        tenantId: TENANT,
        personal: { fullName: "Test Teacher" },
      })),
      delete: jest.fn(async () => undefined),
      update: jest.fn(async () => undefined),
    };
    const service = new StaffService(staffRepo, { cascadeStore: fakeStore });

    await service.delete(TENANT, "stf-1", "user-1");

    expect(staffRepo.delete).toHaveBeenCalledWith("stf-1", TENANT);
    expect(fakeStore.listByTenant).toHaveBeenCalledWith("leave_requests", TENANT);
    expect(store.leave_requests.has("l-own")).toBe(false);
    expect(store.leave_requests.has("l-other")).toBe(true);
    expect(store.payroll.has("p-own")).toBe(false);
    expect(store.users.has("u-own")).toBe(false);
    expect(store.sections.get("sec-1")).toEqual(
      expect.objectContaining({ classTeacherId: null, classTeacherName: "", incharge: "" })
    );
  });
});
