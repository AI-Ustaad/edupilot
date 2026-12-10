// T11: StaffAttendanceRepository owns the `staff_attendance` collection.
import { StaffAttendanceRepository } from "@/repositories/staff-attendance.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("StaffAttendanceRepository [T11]", () => {
  let repo: StaffAttendanceRepository;
  let mockCollection: jest.Mock;
  let mockBatch: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    const adminDb = require("@/lib/firebase-admin").adminDb;
    mockCollection = adminDb.collection as jest.Mock;
    mockBatch = adminDb.batch as jest.Mock;
    repo = new StaffAttendanceRepository();
  });

  it("findByTenantAndDate queries staff_attendance by tenantId and date", async () => {
    const docs = [
      { id: "s1_2026-12-09", data: () => ({ staffId: "s1", status: "present" }) },
      { id: "s2_2026-12-09", data: () => ({ staffId: "s2", status: "absent" }) },
    ];
    const mockGet = jest.fn().mockResolvedValue({ docs });
    const mockWhere = jest.fn().mockReturnThis();
    mockCollection.mockReturnValue({ where: mockWhere, get: mockGet });

    const result = await repo.findByTenantAndDate("tenant-1", "2026-12-09");

    expect(mockCollection).toHaveBeenCalledWith("staff_attendance");
    expect(mockWhere).toHaveBeenCalledWith("tenantId", "==", "tenant-1");
    expect(mockWhere).toHaveBeenCalledWith("date", "==", "2026-12-09");
    expect(result).toEqual([
      { id: "s1_2026-12-09", staffId: "s1", status: "present" },
      { id: "s2_2026-12-09", staffId: "s2", status: "absent" },
    ]);
  });

  it("saveBatch upserts one merged doc per record as `${staffId}_${date}`", async () => {
    const mockSet = jest.fn();
    const mockCommit = jest.fn().mockResolvedValue(undefined);
    const mockDoc = jest.fn((id: string) => ({ id }));
    mockCollection.mockReturnValue({ doc: mockDoc });
    mockBatch.mockReturnValue({ set: mockSet, commit: mockCommit });

    await repo.saveBatch(
      "tenant-1",
      [
        { staffId: "s1", staffName: "A", date: "2026-12-09", status: "present", remarks: "" },
        { staffId: "s2", staffName: "B", date: "2026-12-09", status: "absent", remarks: "sick" },
      ],
      "admin-1"
    );

    expect(mockDoc).toHaveBeenCalledWith("s1_2026-12-09");
    expect(mockDoc).toHaveBeenCalledWith("s2_2026-12-09");
    expect(mockSet).toHaveBeenCalledTimes(2);
    expect(mockSet).toHaveBeenCalledWith(
      { id: "s1_2026-12-09" },
      expect.objectContaining({
        tenantId: "tenant-1",
        staffId: "s1",
        staffName: "A",
        date: "2026-12-09",
        status: "present",
        markedBy: "admin-1",
      }),
      { merge: true }
    );
    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it("saveBatch with no records does not touch Firestore", async () => {
    await repo.saveBatch("tenant-1", [], "admin-1");
    expect(mockBatch).not.toHaveBeenCalled();
    expect(mockCollection).not.toHaveBeenCalled();
  });
});
