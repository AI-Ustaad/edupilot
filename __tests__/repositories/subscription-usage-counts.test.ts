// T11: the new count methods behind the subscriptions usage panel.
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

function mockTenantQuery(docs: Array<{ data: () => Record<string, unknown> }>) {
  const adminDb = require("@/lib/firebase-admin").adminDb;
  const mockGet = jest.fn().mockResolvedValue({ docs });
  const mockWhere = jest.fn().mockReturnThis();
  (adminDb.collection as jest.Mock).mockReturnValue({ where: mockWhere, get: mockGet });
  return { mockWhere, mockGet };
}

describe("T11: repository usage counts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("StudentRepository.countNonDeleted excludes deleted students", async () => {
    const { mockWhere } = mockTenantQuery([
      { data: () => ({}) },
      { data: () => ({ deleted: true }) },
      { data: () => ({ deleted: false }) },
    ]);
    const count = await new StudentRepository().countNonDeleted("tenant-1");
    expect(mockWhere).toHaveBeenCalledWith("tenantId", "==", "tenant-1");
    expect(count).toBe(2);
  });

  it("StaffRepository.countNonTerminated excludes deleted and terminated staff", async () => {
    mockTenantQuery([
      { data: () => ({ status: "active" }) },
      { data: () => ({ deleted: true, status: "active" }) },
      { data: () => ({ status: "terminated" }) },
      { data: () => ({}) },
    ]);
    const count = await new StaffRepository().countNonTerminated("tenant-1");
    expect(count).toBe(2);
  });
});
