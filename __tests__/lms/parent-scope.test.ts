// __tests__/lms/parent-scope.test.ts
// Parent scoping guard (Top 10 #6): a parent may only touch LMS data for
// students linked to their portal account (parent doc `studentIds`).
import { assertParentLinkedToStudent } from "@/lib/lms/parent-scope";

jest.mock("@/services/parents.service", () => ({
  ParentsService: jest.fn(() => ({
    isParentOf: jest.fn(),
  })),
}));

describe("assertParentLinkedToStudent", () => {
  const tenantId = "tenant-1";
  const parentUid = "parent-1";

  function serviceWith(linked: (studentId: string) => boolean) {
    return {
      isParentOf: jest.fn(async (_uid: string, studentId: string, _t: string) => linked(studentId)),
    } as any;
  }

  test("linked child → resolves (no throw)", async () => {
    const svc = serviceWith((id) => id === "child-1");
    await expect(
      assertParentLinkedToStudent(parentUid, "child-1", tenantId, svc)
    ).resolves.toBeUndefined();
    expect(svc.isParentOf).toHaveBeenCalledWith(parentUid, "child-1", tenantId);
  });

  test("unlinked child → throws 403 ForbiddenException", async () => {
    const svc = serviceWith((id) => id === "child-1");
    await expect(
      assertParentLinkedToStudent(parentUid, "child-2", tenantId, svc)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test("parent with no linked children → throws for any student", async () => {
    const svc = serviceWith(() => false);
    await expect(
      assertParentLinkedToStudent(parentUid, "child-1", tenantId, svc)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test("cross-tenant lookup is scoped by tenantId", async () => {
    const svc = serviceWith(() => true);
    await assertParentLinkedToStudent(parentUid, "child-1", "other-tenant", svc);
    expect(svc.isParentOf).toHaveBeenCalledWith(parentUid, "child-1", "other-tenant");
  });
});
