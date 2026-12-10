// T11: POST /api/v1/fees/structure builds the fee-structure documents and
// hands them to FeeStructureRepository.upsertFeeStructures — no adminDb in
// the route. The repository is mocked; validation stays real.
jest.mock("@/route-helpers", () => ({
  withErrorHandler: (handler: any) => handler,
}));
jest.mock("@/route-helpers/withAuthAndPermission", () => ({
  withAuthAndPermission: (_perm: any, handler: any) => handler,
}));
jest.mock("@/lib/cache", () => ({
  invalidateCache: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("@/repositories/fee-structure.repository", () => ({
  FeeStructureRepository: jest.fn().mockImplementation(() => ({
    getFeeStructures: jest.fn().mockResolvedValue([]),
    upsertFeeStructures: jest.fn().mockResolvedValue(undefined),
  })),
}));

import { GET, POST } from "@/app/api/v1/fees/structure/route";
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";

const repoInstance = (
  FeeStructureRepository as unknown as jest.Mock
).mock.results[0].value as {
  getFeeStructures: jest.Mock;
  upsertFeeStructures: jest.Mock;
};

const CTX = { user: { tenantId: "tenant-1", uid: "admin-1" } } as any;

describe("T11: fee-structure route uses the repository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("GET returns the defaults when the repository has no structures", async () => {
    const res = await GET(new Request("http://localhost/api/v1/fees/structure"), CTX);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(repoInstance.getFeeStructures).toHaveBeenCalledWith("tenant-1");
    expect(json.data.isDefault).toBe(true);
    expect(json.data.classFees).toHaveLength(10);
  });

  it("POST upserts class fees, categories and discounts through the repository", async () => {
    const req = new Request("http://localhost/api/v1/fees/structure", {
      method: "POST",
      body: JSON.stringify({
        classFees: [{ classGrade: "Class 1", amount: 5000 }],
        categories: [{ name: "Admission Fee", feeType: "Admission", amount: 10000, frequency: "One-Time" }],
        discounts: [{ name: "Sibling Discount", percentage: 20, type: "percentage" }],
      }),
    });

    const res = await POST(req, CTX);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(repoInstance.upsertFeeStructures).toHaveBeenCalledTimes(1);
    const entries = repoInstance.upsertFeeStructures.mock.calls[0][0];
    expect(entries.map((e: any) => e.id)).toEqual([
      "fee_struct_tenant-1_class_1",
      "fee_cat_tenant-1_admission_fee",
      "fee_disc_tenant-1",
    ]);
    expect(entries[0].data).toEqual(
      expect.objectContaining({ name: "Class 1 Tuition Fee", amount: 5000, tenantId: "tenant-1", updatedBy: "admin-1" })
    );
    expect(entries[2].data).toEqual(
      expect.objectContaining({ name: "discounts_config", tenantId: "tenant-1" })
    );
    expect(json.data.classFees).toHaveLength(1);
  });

  it("POST with a negative amount is rejected before any write", async () => {
    const req = new Request("http://localhost/api/v1/fees/structure", {
      method: "POST",
      body: JSON.stringify({
        classFees: [{ classGrade: "Class 1", amount: -1 }],
        categories: [],
        discounts: [],
      }),
    });

    const res = await POST(req, CTX);
    expect(res.status).toBe(400);
    expect(repoInstance.upsertFeeStructures).not.toHaveBeenCalled();
  });
});
