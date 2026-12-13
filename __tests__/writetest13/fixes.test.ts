// Write-test FAILs 13 Dec 2026 — spec: spec-write-test13.md
import { InquirySchema } from "@/validators/admission/AdmissionApplicationValidator";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";
import { TimetableService } from "@/services/timetable.service";
import { StudentService } from "@/services/StudentService";
import { createVideoLectureSchema } from "@/lib/validation/video-lecture.schema";
import { createSyllabusSchema } from "@/lib/validation/syllabus.schema";
import * as fs from "fs";
import * as path from "path";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined), subscribe: jest.fn() },
}));

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

// P0 Admissions: walk-in inquiry without email/phone must persist.
test("inquiry without guardian email/phone is valid; bad email rejected", () => {
  const ok = InquirySchema.parse({
    studentFirstName: "Test", guardianName: "Guardian", classAppliedFor: "Class 1",
  });
  expect(ok.guardianEmail).toBe("");
  expect(ok.guardianPhone).toBe("");
  expect(() => InquirySchema.parse({
    studentFirstName: "Test", guardianName: "Guardian", classAppliedFor: "Class 1",
    guardianEmail: "not-an-email",
  })).toThrow();
});

test("createInquiry persists and lists (no silent no-op)", async () => {
  const docs = new Map<string, any>();
  const repo: any = {
    create: async (data: any, tenantId: string) => { docs.set("a1", { ...data, id: "a1", tenantId }); return "a1"; },
    findById: async (id: string) => docs.get(id) ?? null,
    findAll: async () => [...docs.values()],
    findByStage: async () => [...docs.values()],
    update: async () => {},
  };
  const svc = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
  const created = await svc.createInquiry("t1", {
    studentFirstName: "Test", guardianName: "Guardian", classAppliedFor: "Class 1", source: "walk-in",
  } as any);
  expect(created.studentFirstName).toBe("Test");
  expect(await svc.listApplications("t1")).toHaveLength(1);
  await expect(svc.createInquiry("t1", { studentFirstName: "T" } as any)).rejects.toThrow(/required/);
});

// P0 Library: array payloads survive parsing (catalogue/issue dropdown).
test("safeObject preserves arrays; safeArray reads catalogue response", () => {
  const books = [{ id: "b1", title: "Book", totalCopies: 2, availableCopies: 2 }];
  expect(safeObject({ data: { success: true, data: books } })).toEqual(books);
  expect(safeArray({ data: { success: true, data: books } })).toEqual(books);
  const page = read("app/(protected)/admin/library/page.tsx");
  expect(page).not.toContain("safeObject(await");
  expect(page).toContain('safeArray(await apiClient.get("/library/books"))');
});

// P0 Departments + P1 timetable delete: gates held by admin.
test("admin holds staff.manage and timetable.delete", () => {
  expect(ROLE_PERMISSIONS.admin).toContain("staff.manage");
  expect(ROLE_PERMISSIONS.admin).toContain("timetable.delete");
  expect(fs.existsSync(path.join(process.cwd(), "app/api/v1/departments/[id]/route.ts"))).toBe(true);
});

// P1 Behavior: record invalidates history.
test("behavior record invalidates behaviorLogs history", () => {
  const hook = read("hooks/useTeacher.ts");
  expect(hook).toContain('invalidateQueries({ queryKey: ["behaviorLogs"] })');
});

// P1 Timetable: read never wipes/reseeds; TEST class entry persists, delete sticks.
test("timetable listEntries is a pure read (no wipe/reseed)", async () => {
  const entries = [
    { id: "e1", day: "Monday", period: "1", subject: "English", classGrade: "Class TEST Class", section: "A", teacher: "Hand Typed Teacher", tenantId: "t1" },
  ];
  const repo: any = {
    findAll: jest.fn(async () => entries),
    create: jest.fn(), delete: jest.fn(async () => {}),
    findById: jest.fn(async (id: string) => entries.find((e) => e.id === id) ?? null),
  };
  const staffRepo: any = { findAll: async () => [{ fullName: "Roster Teacher" }] };
  const svc = new TimetableService(repo, staffRepo);
  const list = await svc.listEntries("t1");
  expect(list).toHaveLength(1);
  expect((list[0] as any).classGrade).toBe("Class TEST Class");
  expect(repo.delete).not.toHaveBeenCalled();
  expect(repo.create).not.toHaveBeenCalled();
});

// P1 Deletes: modal, not native confirm.
test("student + health delete use ConfirmDeleteModal, no confirm()", () => {
  for (const f of ["app/(protected)/students/[id]/page.tsx", "app/(protected)/student-profile/page.tsx"]) {
    const src = read(f);
    expect(src).toContain("ConfirmDeleteModal");
    expect(src).not.toContain("confirm(");
  }
});

// P1 Fee 0: no invented Rs 5,000 pending record; profile no fake seeds.
test("new student monthlyFee 0 creates no auto fee record", async () => {
  const feeCreate = jest.fn(async () => "fee1");
  const repo: any = {
    save: jest.fn(async (doc: any) => ({ ...doc, id: "s1" })),
    findByRollNumber: jest.fn(async () => null),
    findAllRollNumbers: jest.fn(async () => [1, 2]),
  };
  const svc = new StudentService(repo, undefined, {
    fees: { create: feeCreate, updateByStudent: jest.fn() } as any,
    sections: { ensureSection: jest.fn(async () => {}) } as any,
  });
  await svc.create({
    fullName: "Test Student", classGrade: "Class 1", section: "A",
    guardianName: "Guardian", guardianEmail: "guardian@gmail.com", monthlyFee: 0,
  } as any, "t1", "u1");
  expect(feeCreate).not.toHaveBeenCalled();
});

test("student profile has no seeded attendance/marks fakes", () => {
  const src = read("app/(protected)/student-profile/page.tsx");
  expect(src).not.toContain("263");
  expect(src).not.toContain("2026-11-15");
  expect(src).toContain("No attendance records yet.");
  expect(src).toContain("No marks records yet.");
});

// P2 Video URL + Study Center create.
test("video lecture URL payload validates; form offers URL mode", () => {
  const parsed = createVideoLectureSchema.parse({
    title: "Lecture", classGrade: "Class 1", subject: "English",
    videoUrl: "https://www.youtube.com/watch?v=abc",
  });
  expect(parsed.videoUrl).toContain("youtube");
  expect(read("components/VideoUploadForm.tsx")).toContain("Video URL (YouTube / link)");
  expect(read("hooks/useVideos.ts")).toContain('apiClient.post("/video-lectures"');
});

test("study center create payload validates; page has create form", () => {
  const parsed = createSyllabusSchema.parse({
    title: "Notes", classGrade: "Class 1", subject: "English", type: "link",
    linkUrl: "https://example.com/notes", fileUrl: "https://example.com/notes",
  });
  expect(parsed.type).toBe("link");
  const page = read("app/(protected)/study-center/page.tsx");
  expect(page).toContain("Add study material");
  expect(page).toContain("useCreateSyllabus");
});
