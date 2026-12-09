// T11: FeeStructureRepository.upsertFeeStructures owns the batch write.
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("FeeStructureRepository.upsertFeeStructures [T11]", () => {
  let repo: FeeStructureRepository;
  let mockCollection: jest.Mock;
  let mockBatch: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    const adminDb = require("@/lib/firebase-admin").adminDb;
    mockCollection = adminDb.collection as jest.Mock;
    mockBatch = adminDb.batch as jest.Mock;
    repo = new FeeStructureRepository();
  });

  it("writes every entry with merge:true and commits once", async () => {
    const mockSet = jest.fn();
    const mockCommit = jest.fn().mockResolvedValue(undefined);
    const mockDoc = jest.fn((id: string) => ({ id }));
    mockCollection.mockReturnValue({ doc: mockDoc });
    mockBatch.mockReturnValue({ set: mockSet, commit: mockCommit });

    const classFee = { id: "fee_struct_t1_class_1", name: "Class 1 Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly", tenantId: "t1", deleted: false };
    const discount = { id: "fee_disc_t1", name: "discounts_config", discounts: [], tenantId: "t1", deleted: false };
    await repo.upsertFeeStructures([
      { id: classFee.id, data: classFee as any },
      { id: discount.id, data: discount as any },
    ]);

    expect(mockCollection).toHaveBeenCalledWith("fee_structures");
    expect(mockDoc).toHaveBeenCalledWith("fee_struct_t1_class_1");
    expect(mockDoc).toHaveBeenCalledWith("fee_disc_t1");
    expect(mockSet).toHaveBeenCalledTimes(2);
    expect(mockSet).toHaveBeenCalledWith({ id: "fee_struct_t1_class_1" }, classFee, { merge: true });
    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it("with no entries does not touch Firestore", async () => {
    await repo.upsertFeeStructures([]);
    expect(mockBatch).not.toHaveBeenCalled();
    expect(mockCollection).not.toHaveBeenCalled();
  });
});
