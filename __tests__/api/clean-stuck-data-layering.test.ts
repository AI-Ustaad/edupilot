// T11: runStuckDataCleanup drives IMaintenanceRepository — no adminDb in
// the route. The repository is mocked; predicates and counts are asserted.
// adminAuth is mocked (getUserByEmail rejects) so the parent step's Auth
// lookup never touches real Firebase.
jest.mock("@/lib/firebase-admin", () => ({
  adminAuth: {
    getUserByEmail: jest.fn().mockRejectedValue(new Error("no such user")),
    deleteUser: jest.fn().mockResolvedValue(undefined),
  },
}));

import { runStuckDataCleanup } from "@/app/api/v1/admin/clean-stuck-data/route";
import type { IMaintenanceRepository, MaintenanceDoc } from "@/interfaces/IMaintenanceRepository";

function doc(id: string, data: Record<string, unknown>): MaintenanceDoc {
  return { id, data: () => data };
}

function mockRepo(docsByCollection: Record<string, MaintenanceDoc[]>): IMaintenanceRepository & {
  deleteDoc: jest.Mock;
  listByTenant: jest.Mock;
  findUsersByEmail: jest.Mock;
} {
  return {
    listByTenant: jest.fn(async (collection: string) => docsByCollection[collection] || []),
    deleteDoc: jest.fn(async () => undefined),
    findUsersByEmail: jest.fn(async () => []),
  };
}

describe("T11: runStuckDataCleanup uses MaintenanceRepository", () => {
  it("deletes TEST homework and dummy timetable rows, keeps real rows", async () => {
    const repo = mockRepo({
      homework: [
        doc("hw-test", { title: "TEST — Audit Homework 3" }),
        doc("hw-real", { title: "Fractions Worksheet" }),
      ],
      timetable: [
        doc("tt-dummy", { teacher: "Muhammad Aslam" }),
        doc("tt-real", { teacher: "Real Teacher" }),
      ],
    });

    const counts = await runStuckDataCleanup("tenant-1", {}, repo);

    expect(repo.listByTenant).toHaveBeenCalledWith("homework", "tenant-1");
    expect(repo.deleteDoc).toHaveBeenCalledWith("homework", "hw-test");
    expect(repo.deleteDoc).not.toHaveBeenCalledWith("homework", "hw-real");
    expect(repo.deleteDoc).toHaveBeenCalledWith("timetable", "tt-dummy");
    expect(repo.deleteDoc).not.toHaveBeenCalledWith("timetable", "tt-real");
    expect(counts.homework).toBe(1);
    expect(counts.timetable).toBe(1);
  });

  it("deletes duplicate behaviour records and keeps the first occurrence", async () => {
    const repo = mockRepo({
      behavior: [
        doc("b1", { studentId: "s1", points: 5, notes: "Good work" }),
        doc("b2", { studentId: "s1", points: 5, notes: "Good work" }),
      ],
    });

    const counts = await runStuckDataCleanup("tenant-1", {}, repo);

    expect(repo.deleteDoc).toHaveBeenCalledTimes(1);
    expect(repo.deleteDoc).toHaveBeenCalledWith("behavior", "b2");
    expect(counts.behavior).toBe(1);
  });

  it("looks up the parent only when parentEmail is given", async () => {
    const repo = mockRepo({});
    repo.findUsersByEmail.mockResolvedValue([doc("user-parent-1", { email: "p@example.com" })]);

    const withoutEmail = await runStuckDataCleanup("tenant-1", {}, repo);
    expect(repo.findUsersByEmail).not.toHaveBeenCalled();
    expect(withoutEmail.users).toBe(0);

    const withEmail = await runStuckDataCleanup("tenant-1", { parentEmail: "p@example.com" }, repo);
    expect(repo.findUsersByEmail).toHaveBeenCalledWith("p@example.com");
    expect(repo.deleteDoc).toHaveBeenCalledWith("users", "user-parent-1");
    expect(withEmail.users).toBe(1);
  });
});
