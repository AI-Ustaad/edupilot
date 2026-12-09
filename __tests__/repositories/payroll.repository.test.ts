// T11: PayrollRepository owns the `payroll` collection.
import { PayrollRepository } from "@/repositories/payroll.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("PayrollRepository [T11]", () => {
  let repo: PayrollRepository;
  let mockCollection: jest.Mock;
  let mockBatch: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    const adminDb = require("@/lib/firebase-admin").adminDb;
    mockCollection = adminDb.collection as jest.Mock;
    mockBatch = adminDb.batch as jest.Mock;
    repo = new PayrollRepository();
  });

  it("findByTenantAndMonth queries payroll by tenantId and month", async () => {
    const mockGet = jest.fn().mockResolvedValue({
      docs: [{ id: "payroll_s1_December_2026", data: () => ({ staffId: "s1", status: "Paid" }) }],
    });
    const mockWhere = jest.fn().mockReturnThis();
    mockCollection.mockReturnValue({ where: mockWhere, get: mockGet });

    const result = await repo.findByTenantAndMonth("tenant-1", "December 2026");

    expect(mockCollection).toHaveBeenCalledWith("payroll");
    expect(mockWhere).toHaveBeenCalledWith("tenantId", "==", "tenant-1");
    expect(mockWhere).toHaveBeenCalledWith("month", "==", "December 2026");
    expect(result).toEqual([{ id: "payroll_s1_December_2026", staffId: "s1", status: "Paid" }]);
  });

  it("findById returns null when the document does not exist", async () => {
    mockCollection.mockReturnValue({
      doc: jest.fn(() => ({ get: jest.fn().mockResolvedValue({ exists: false }) })),
    });
    await expect(repo.findById("payroll_s1_December_2026")).resolves.toBeNull();
  });

  it("save merge-writes one document", async () => {
    const mockSet = jest.fn().mockResolvedValue(undefined);
    mockCollection.mockReturnValue({ doc: jest.fn(() => ({ set: mockSet })) });

    await repo.save("payroll_s1_December_2026", { status: "Paid" });

    expect(mockSet).toHaveBeenCalledWith({ status: "Paid" }, { merge: true });
  });

  it("saveBatch writes every entry with merge:true and commits once", async () => {
    const mockSet = jest.fn();
    const mockCommit = jest.fn().mockResolvedValue(undefined);
    mockCollection.mockReturnValue({ doc: jest.fn((id: string) => ({ id })) });
    mockBatch.mockReturnValue({ set: mockSet, commit: mockCommit });

    await repo.saveBatch([{ id: "a", data: { status: "Paid" } }, { id: "b", data: { status: "Paid" } }]);

    expect(mockSet).toHaveBeenCalledTimes(2);
    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it("saveBatch with no entries does not touch Firestore", async () => {
    await repo.saveBatch([]);
    expect(mockBatch).not.toHaveBeenCalled();
  });
});
