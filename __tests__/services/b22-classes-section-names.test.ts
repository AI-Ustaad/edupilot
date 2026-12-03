// B22 follow-up (N36) — Classes page: staff names must render title-cased.
//
// Root cause: GET /classes runs SectionRepository.reconcileSectionMatrix,
// which reads the staff collection RAW from Firestore — never through
// StaffPersistenceMapper (where B22 normalises on read). The stored staff
// docs still carry the legacy lowercase value ("ghzandar Ali"), so the
// reconcile plants that lowercase name into the section's incharge /
// classTeacherName and returns it; the Classes page then displays the
// stored value verbatim whenever no staffList match masks it.
//
// Fix (display-only, stored values untouched): normalise the names in the
// RETURNED finalSections payload via the shared B22 normalizePersonName.
// The batch writes keep the raw stored values exactly as before.
//
// These tests fail on the unfixed code (returned payload carries the
// lowercase names) and pass once the return seam normalises.

jest.mock("@/lib/firebase-admin", () => {
  const mkDoc = (id: string, data: any) => ({
    id,
    data: () => ({ ...data }),
    ref: { id },
  });
  // Raw stored staff docs — legacy lowercase first names, flat shape as
  // StaffPersistenceMapper.toFirestore writes them (top-level fullName).
  const staffDocs = [
    { id: "stf_01", fullName: "ghzandar Ali", employeeId: "STF-001" },
    { id: "stf_02", fullName: "hamza Nawaz", employeeId: "STF-002" },
    { id: "stf_03", fullName: "fahad Siddiqui", employeeId: "STF-003" },
    { id: "stf_04", fullName: "iqra Qureshi", employeeId: "STF-004" },
    { id: "stf_05", fullName: "hassan Hussain", employeeId: "STF-005" },
  ].map((s) => mkDoc(s.id, { tenantId: "t1", fullName: s.fullName, employeeId: s.employeeId, designation: "SST" }));
  // Stored section docs — incharge planted lowercase by earlier reconciles.
  const sectionDocs = [
    {
      id: "sec-1a",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "A", incharge: "ghzandar Ali", classTeacherName: "ghzandar Ali", classTeacherId: "stf_01", capacity: 30 },
    },
    {
      id: "sec-1b",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "B", incharge: "hamza Nawaz", classTeacherName: "hamza Nawaz", classTeacherId: "stf_02", capacity: 30 },
    },
    {
      id: "sec-1c",
      data: { tenantId: "t1", classGrade: "Class 1", sectionName: "C", incharge: "Unassigned", classTeacherName: "Unassigned", classTeacherId: null, capacity: 30 },
    },
  ].map((s: any) => mkDoc(s.id, s.data));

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
        return coll([]);
      }),
      batch: jest.fn(() => batch),
    },
    dbTimestamp: "2026-12-03T00:00:00.000Z",
  };
});

import { adminDb } from "@/lib/firebase-admin";
import { SectionRepository } from "@/repositories/section.repository";

const byClassSection = (sections: any[], grade: string, sec: string) =>
  sections.find((s: any) => s.classGrade === grade && s.sectionName === sec);

describe("B22 follow-up (N36) — reconcileSectionMatrix returns normalised teacher names", () => {
  it("sections stored with lowercase incharge return title-cased names", async () => {
    const repo = new SectionRepository();
    const sections = await repo.reconcileSectionMatrix("t1");

    expect(sections).toHaveLength(30);

    const sec1A = byClassSection(sections, "Class 1", "A");
    expect(sec1A.incharge).toBe("Ghzandar Ali");
    expect(sec1A.classTeacherName).toBe("Ghzandar Ali");
    expect(sec1A.classTeacherId).toBe("stf_01");

    const sec1B = byClassSection(sections, "Class 1", "B");
    expect(sec1B.incharge).toBe("Hamza Nawaz");
    expect(sec1B.classTeacherName).toBe("Hamza Nawaz");

    // Unassigned section resolved to the deterministic roster teacher
    // (validStaff[2] = fahad Siddiqui) — also title-cased on return.
    const sec1C = byClassSection(sections, "Class 1", "C");
    expect(sec1C.incharge).toBe("Fahad Siddiqui");

    // Missing canonical section created from the deterministic roster
    // teacher (validStaff[3] = iqra Qureshi) — title-cased on return.
    const sec2A = byClassSection(sections, "Class 2", "A");
    expect(sec2A.incharge).toBe("Iqra Qureshi");

    // No returned section carries a stored lowercase name.
    const returned = JSON.stringify(sections);
    expect(returned).not.toContain("ghzandar Ali");
    expect(returned).not.toContain("hamza Nawaz");
    expect(returned).not.toContain("fahad Siddiqui");
    expect(returned).not.toContain("iqra Qureshi");
  });

  it("stored values are untouched — batch writes still carry the raw names", async () => {
    const repo = new SectionRepository();
    await repo.reconcileSectionMatrix("t1");

    const batch = (adminDb.batch as jest.Mock).mock.results[0].value;
    const setPayloads = batch.set.mock.calls.map((c: any[]) => c[1]);
    expect(setPayloads.length).toBeGreaterThan(0);

    // The reconcile's own sync still writes the raw stored values (e.g.
    // the Class 1-C heal plants "fahad Siddiqui"); the fix normalises
    // only what is RETURNED, never what is written.
    const written = JSON.stringify(setPayloads);
    expect(written).toContain("fahad Siddiqui");
    expect(written).not.toContain("Ghzandar Ali");
    expect(written).not.toContain("Hamza Nawaz");
    expect(written).not.toContain("Fahad Siddiqui");
    expect(written).not.toContain("Iqra Qureshi");
  });
});
