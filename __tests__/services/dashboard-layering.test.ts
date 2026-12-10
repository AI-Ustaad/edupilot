// T11: DashboardService aggregates from DashboardDataRepository, never via adminDb.
jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

import { DashboardService } from "@/services/dashboard.service";
import type { IDashboardDataRepository } from "@/interfaces/IDashboardDataRepository";

const TODAY = "2026-12-09";

describe("T11: DashboardService uses DashboardDataRepository", () => {
  it("counts non-deleted students/staff and today's attendance from the repository", async () => {
    const getRawCollections = jest.fn().mockResolvedValue({
      students: [
        { id: "s1", fullName: "A", status: "active", classGrade: "Class 1", section: "A" },
        { id: "s2", fullName: "B", status: "active", deleted: true },
      ],
      staff: [{ id: "st1", fullName: "T", status: "active", designation: "Teacher" }],
      fees: [],
      attendance: [{ id: "a1", studentId: "s1", date: TODAY, status: "present" }],
    });
    const repo = { getRawCollections } as unknown as IDashboardDataRepository;

    const data = await new DashboardService(repo).getDashboardData("tenant-1", TODAY);

    expect(getRawCollections).toHaveBeenCalledWith("tenant-1");
    expect(data.students).toBe(1);
    expect(data.staff).toBe(1);
    expect(data.todayAttendance.present).toBe(1);
    expect(data.todayAttendance.totalStudents).toBe(1);
  });
});
