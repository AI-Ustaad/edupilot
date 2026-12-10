/**
 * @jest-environment node
 */
// __tests__/repositories/section.repository.t8.test.ts
//
// T8: SectionRepository.reconcileSectionMatrix used to (a) drop every
// non-A/B/C section from the GET /classes response — a tenant with
// ["Blue","Red"] sections never saw them — and (b) rewrite stored
// "Blue" student/fee sections to "E" via cleanSectionName in its
// self-heal. Both are fixed: custom sections are returned alongside the
// canonical matrix, and names are preserved verbatim.

jest.mock("@/lib/firebase-admin", () => {
  const mkDoc = (id: string, data: any) => ({
    id,
    data: () => ({ ...data }),
    ref: { id },
  });
  const staffDocs = [
    { id: "stf_01", fullName: "Ghzandar Ali", employeeId: "STF-001" },
  ].map((s) => mkDoc(s.id, { tenantId: "t1", fullName: s.fullName, employeeId: s.employeeId, designation: "SST" }));
  // Stored section docs: one canonical row plus the tenant's custom names.
  const sectionDocs = [
    {
      id: "sec-1a",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "A", incharge: "Ghzandar Ali", classTeacherName: "Ghzandar Ali", classTeacherId: "stf_01", capacity: 30 },
    },
    {
      id: "sec-1blue",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "Blue", incharge: "Ghzandar Ali", classTeacherName: "Ghzandar Ali", classTeacherId: "stf_01", capacity: 30 },
    },
    {
      id: "sec-1red",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "Red", incharge: "Ghzandar Ali", classTeacherName: "Ghzandar Ali", classTeacherId: "stf_01", capacity: 30 },
    },
  ].map((s: any) => mkDoc(s.id, s.data));
  // A student stored in the custom "Blue" section.
  const studentDocs = [
    mkDoc("stu_1", { tenantId: "t1", classGrade: "Class 1", section: "Blue", sectionName: "Blue" }),
  ];

  const batch = {
    set: jest.fn(),
    delete: jest.fn(),
    commit: jest.fn(async () => {}),
  };
  const coll = (docs: any[]) => ({
    where: jest.fn(() => ({
      get: jest.fn(async () => ({ docs, size: docs.length, empty: docs.length === 0 })),
    })),
    doc: jest.fn((id: string) => ({ id })),
    get: jest.fn(async () => ({ docs, size: docs.length, empty: docs.length === 0 })),
  });
  return {
    adminDb: {
      collection: jest.fn((name: string) => {
        if (name === "sections") return coll(sectionDocs);
        if (name === "staff") return coll(staffDocs);
        if (name === "students") return coll(studentDocs);
        return coll([]);
      }),
      batch: jest.fn(() => batch),
    },
    dbTimestamp: "2026-12-03T00:00:00.000Z",
  };
});

import { adminDb } from "@/lib/firebase-admin";
import { SectionRepository } from "@/repositories/section.repository";

describe("reconcileSectionMatrix (T8) — custom section names survive", () => {
  it("returns the tenant's Blue/Red sections alongside the canonical matrix", async () => {
    const repo = new SectionRepository();
    const sections = await repo.reconcileSectionMatrix("t1");

    const names = sections
      .filter((s: any) => s.classGrade === "Class 1")
      .map((s: any) => s.sectionName);
    expect(names).toContain("Blue");
    expect(names).toContain("Red");
    expect(names).toContain("A");
    // 30 canonical rows + the 2 custom rows.
    expect(sections).toHaveLength(32);
  });

  it("does not rewrite a stored 'Blue' student section to 'E' in the self-heal", async () => {
    const repo = new SectionRepository();
    await repo.reconcileSectionMatrix("t1");

    const batch = (adminDb.batch as jest.Mock).mock.results[0].value;
    const setPayloads = batch.set.mock.calls.map((c: any[]) => c[1]);
    for (const payload of setPayloads) {
      expect(payload.section).not.toBe("E");
      expect(payload.sectionName).not.toBe("E");
    }
    // No write touches the Blue student row at all.
    const studentWrites = setPayloads.filter(
      (p: any) => p.section === "Blue" || p.sectionName === "Blue"
    );
    expect(studentWrites).toHaveLength(0);
  });
});
