// B22 follow-up — staff name normalisation must reach the timetable rows
// and the AI rosters, not just the staff list / dropdowns / Payroll.
//
// Root cause pinned here: StaffRepository extends BaseRepository, whose
// findAll returns raw Firestore docs and never passes through the
// StaffPersistenceMapper (where B22 normalises on read). So both consumers
// of findAll see the stored lowercase value ("ghzandar Ali"):
//  1. TimetableService.listEntries returns stored rows verbatim, and the
//     B15 heal never fires for them — "ghzandar Ali" matches a roster
//     teacher case-insensitively, so it is never an orphan. The 22 live
//     rows kept displaying the lowercase name.
//  2. summarizeStaffRoster (lib/ai/tenant-snapshot.ts) built the roster
//     line from fullName verbatim, so Copilot / Assistant showed
//     "ghzandar Ali (STF-001, SST)".
// These tests fail on the unfixed code (verified via git stash of the two
// source files).
import { TimetableService } from "@/services/timetable.service";
import { summarizeStaffRoster } from "@/lib/ai/tenant-snapshot";

const ROSTER_RAW = [
  "ghzandar Ali",
  "Fahad Siddiqui",
  "Hamza Nawaz",
  "Hassan Hussain",
  "Hamza Khan",
  "Bilal Sheikh",
  "Ali Ansari",
  "Usman Haider",
  "Iqra Qureshi",
  "Muneeb Ahmed",
];

function makeTimetableRepo(initial: any[] = []) {
  let rows: any[] = initial.map((e, i) => ({ id: e.id || `tt_${i}`, ...e }));
  let counter = rows.length;
  return {
    findAll: jest.fn(async () => rows.map((r) => ({ ...r }))),
    create: jest.fn(async (data: any) => {
      const id = `tt_${counter++}`;
      rows.push({ id, ...data });
      return id;
    }),
    delete: jest.fn(async (id: string) => {
      rows = rows.filter((r) => r.id !== id);
    }),
    // Exposes the STORED rows so the test can prove the fix is display-only.
    storedRows: () => rows.map((r) => ({ ...r })),
  };
}

function makeStaffRepo(members: any[]) {
  return {
    findAll: jest.fn(async () => members),
  };
}

const rosterMembers = (names: string[]) =>
  names.map((fullName, i) => ({ id: `stf_${i}`, fullName, tenantId: "t1" }));

describe("B22 follow-up — timetable rows show the roster's normalised name", () => {
  it("rows stored as 'ghzandar Ali' display as 'Ghzandar Ali' — no wipe, no rewrite", async () => {
    const rows = [
      { day: "Monday", period: "1", subject: "English", classGrade: "Class 1", section: "A", teacher: "ghzandar Ali" },
      { day: "Monday", period: "2", subject: "Urdu", classGrade: "Class 1", section: "A", teacher: "Iqra Qureshi" },
      { day: "Monday", period: "4", subject: "Break / Recess", classGrade: "Class 1", section: "A", teacher: "Duty Staff" },
    ];
    const repo = makeTimetableRepo(rows);
    const service = new TimetableService(
      repo as any,
      makeStaffRepo(rosterMembers(ROSTER_RAW)) as any
    );

    const entries = await service.listEntries("t1");

    expect(entries).toHaveLength(3);
    expect(entries[0].teacher).toBe("Ghzandar Ali");
    expect(entries[1].teacher).toBe("Iqra Qureshi");
    expect(entries[2].teacher).toBe("Duty Staff");
    expect(entries.some((e: any) => e.teacher === "ghzandar Ali")).toBe(false);
    // Display-only: no wipe, no reseed, stored rows untouched.
    expect(repo.delete).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.storedRows()[0].teacher).toBe("ghzandar Ali");
  });

  it("explicit seed plants normalised names when the roster itself is stored lowercase", async () => {
    const repo = makeTimetableRepo([]);
    const service = new TimetableService(
      repo as any,
      makeStaffRepo(rosterMembers(ROSTER_RAW)) as any
    );

    await service.reconcileDefaultTimetable("t1");
    const entries = await service.listEntries("t1");

    const academic = entries.filter((e: any) => e.subject !== "Break / Recess");
    expect(academic.length).toBeGreaterThan(0);
    expect(entries.some((e: any) => e.teacher === "ghzandar Ali")).toBe(false);
    expect(entries.some((e: any) => e.teacher === "Ghzandar Ali")).toBe(true);
  });

  it("non-roster teacher rows persist on read, roster names normalised (13 Dec)", async () => {
    const rows = [
      { day: "Monday", period: "1", subject: "English", classGrade: "Class 1", section: "A", teacher: "ghzandar Ali" },
      { day: "Monday", period: "2", subject: "Urdu", classGrade: "Class 1", section: "A", teacher: "Visiting Lecturer" },
    ];
    const repo = makeTimetableRepo(rows);
    const service = new TimetableService(
      repo as any,
      makeStaffRepo(rosterMembers(ROSTER_RAW)) as any
    );

    const entries = await service.listEntries("t1");

    // Manual entries persist exactly as entered; only display names of
    // roster teachers are normalised. No wipe/reseed on read.
    expect(entries.some((e: any) => e.teacher === "Visiting Lecturer")).toBe(true);
    expect(repo.delete).not.toHaveBeenCalled();
    expect(entries.some((e: any) => e.teacher === "ghzandar Ali")).toBe(false);
    expect(entries.some((e: any) => e.teacher === "Ghzandar Ali")).toBe(true);
  });
});

describe("B22 follow-up — AI rosters list normalised staff names", () => {
  it("roster line shows 'Ghzandar Ali (STF-001, SST)', never the stored lowercase", () => {
    const summary = summarizeStaffRoster([
      { employeeId: "STF-001", fullName: "ghzandar Ali", designation: "SST" },
      { employeeId: "STF-003", fullName: "Saima Bano", designation: "SST" },
    ]);

    expect(summary.summary).toContain("Ghzandar Ali (STF-001, SST)");
    expect(summary.summary).not.toContain("ghzandar Ali");
    expect(summary.rosterLine).toContain("Ghzandar Ali (STF-001, SST)");
  });

  it("mixed-case names are preserved, not re-cased (shared normaliser contract)", () => {
    const summary = summarizeStaffRoster([
      { employeeId: "STF-001", fullName: "ali McDonald", designation: "SST" },
    ]);

    expect(summary.summary).toContain("Ali McDonald (STF-001, SST)");
  });

  it("blank names still fall back to 'Unnamed staff member'", () => {
    const summary = summarizeStaffRoster([
      { employeeId: "STF-001", fullName: "   ", designation: "SST" },
    ]);

    expect(summary.summary).toContain("Unnamed staff member (STF-001, SST)");
  });
});
