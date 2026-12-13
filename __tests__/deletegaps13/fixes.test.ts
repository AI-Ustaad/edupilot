// Delete gaps retest13B: library/health/study/admissions delete controls.
import * as fs from "fs";
import * as path from "path";
import { AdmissionsPortalService } from "@/services/AdmissionsPortalService";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined), subscribe: jest.fn() },
}));
const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

test("library delete uses ConfirmDeleteModal, no window.confirm", () => {
  const src = read("app/(protected)/admin/library/page.tsx");
  expect(src).not.toContain("window.confirm");
  expect(src).toContain("ConfirmDeleteModal");
  expect(src).toContain("setBookToDelete(b)");
  // API refuses active loans, UI surfaces the message
  expect(read("app/api/v1/library/books/[id]/route.ts")).toContain("ACTIVE_LOANS_EXIST");
  expect(src).toContain("extractErrorMessage");
});

test("health delete modal is actually rendered and wired", () => {
  const src = read("app/(protected)/student-profile/page.tsx");
  expect(src).toContain("<ConfirmDeleteModal");
  expect(src).toContain("isOpen={confirmHealthDelete}");
  expect(src).toContain("deleteHealth.mutateAsync()");
});

test("study center material has delete control + modal", () => {
  const src = read("app/(protected)/study-center/page.tsx");
  expect(src).toContain("useDeleteSyllabus");
  expect(src).toContain("PERMISSIONS.syllabus.delete");
  expect(src).toContain("<ConfirmDeleteModal");
});

test("admissions inquiry delete: soft, excluded from list/get, enrolled refused", async () => {
  const docs = new Map<string, any>([
    ["a1", { id: "a1", tenantId: "t1", studentFirstName: "Test", stage: "new" }],
    ["a2", { id: "a2", tenantId: "t1", studentFirstName: "Enrolled", stage: "enrolled", studentId: "s1" }],
  ]);
  const repo: any = {
    create: async () => "x",
    findById: async (id: string) => docs.get(id) ?? null,
    findAll: async () => [...docs.values()],
    findByStage: async () => [...docs.values()],
    update: async (id: string, patch: any) => docs.set(id, { ...docs.get(id), ...patch }),
  };
  const svc = new AdmissionsPortalService(repo, { create: jest.fn() } as any);
  await svc.deleteApplication("t1", "a1", "admin1");
  expect(docs.get("a1").isDeleted).toBe(true);
  expect(docs.get("a1").deletedBy).toBe("admin1");
  expect((await svc.listApplications("t1")).map((a) => a.id)).toEqual(["a2"]);
  expect(await svc.getApplication("t1", "a1")).toBeNull();
  await expect(svc.deleteApplication("t1", "a1", "admin1")).rejects.toThrow(/not found/);
  await expect(svc.deleteApplication("t1", "a2", "admin1")).rejects.toThrow(/enrolled/);
});

test("admissions delete route + UI + admin permission", () => {
  expect(read("app/api/v1/admissions/applications/[id]/route.ts")).toContain("PERMISSIONS.admissions.delete");
  const ui = read("app/(protected)/admin/admissions/page.tsx");
  expect(ui).toContain("Delete inquiry");
  expect(ui).toContain("<ConfirmDeleteModal");
  const admin: string[] = (ROLE_PERMISSIONS as any).admin || (ROLE_PERMISSIONS as any).schoolAdmin || [];
  expect(admin).toContain("admissions.delete");
  expect(admin).toContain("library.delete");
  expect(admin).toContain("syllabus.delete");
});
