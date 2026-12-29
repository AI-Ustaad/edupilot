import { findPortalParentUid, sortChatMessages } from "@/lib/chat/portalParent";
import { resolveFeeAmount, firstFeeAmount } from "@/lib/fees/amount";
import { safeObject } from "@/lib/api/safeResponse";
import { CreateFeeSchema } from "@/dto/CreateFeeDTO";

describe("audit29 round2 — chat portal resolution", () => {
  const parents = [
    { id: "doc1", userId: "uid-portal", name: "TEST Parent", studentIds: ["stu-ahmed"] },
    { id: "uid-new", name: "Other", studentIds: ["stu-2"] },
    { id: "gone", userId: "uid-gone", deleted: true, studentIds: ["stu-3"] },
  ];
  it("resolves by studentIds link, not guardian/portal name", () => {
    expect(findPortalParentUid(parents, "stu-ahmed")).toBe("uid-portal");
  });
  it("falls back to doc id when userId absent (new docs)", () => {
    expect(findPortalParentUid(parents, "stu-2")).toBe("uid-new");
  });
  it("returns null for unlinked/deleted", () => {
    expect(findPortalParentUid(parents, "stu-3")).toBeNull();
    expect(findPortalParentUid(parents, "nope")).toBeNull();
    expect(findPortalParentUid([], "")).toBeNull();
  });
  it("sorts history by createdAt in memory (no composite index)", () => {
    const msgs = [
      { id: "b", createdAt: "2026-12-29T10:00:00Z" },
      { id: "a", createdAt: { _seconds: 1767000000 } },
      { id: "c", createdAt: new Date("2026-12-29T11:00:00Z") },
    ];
    expect(sortChatMessages(msgs).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});

describe("audit29 round2 — fee category envelope", () => {
  it("safeObject unwraps axios + API envelope to categories", () => {
    const res = { status: 200, data: { success: true, data: { categories: [{ name: "New" }], classFees: [] } } };
    expect(safeObject(res).categories).toEqual([{ name: "New" }]);
  });
});

describe("audit29 round2 — explicit fee 0", () => {
  it("resolveFeeAmount keeps 0, defaults only missing", () => {
    expect(resolveFeeAmount(0)).toBe(0);
    expect(resolveFeeAmount("0")).toBe(0);
    expect(resolveFeeAmount(undefined)).toBe(5000);
    expect(resolveFeeAmount(null)).toBe(5000);
    expect(resolveFeeAmount("")).toBe(5000);
    expect(resolveFeeAmount(2500)).toBe(2500);
  });
  it("firstFeeAmount treats 0 as present", () => {
    expect(firstFeeAmount(0, 5000)).toBe(0);
    expect(firstFeeAmount(undefined, 0)).toBe(0);
    expect(firstFeeAmount(undefined, null)).toBe(5000);
  });
  it("CreateFeeSchema accepts amount/amountPaid 0, rejects negative", () => {
    const base = { studentId: "s1", feeMonth: "December 2026" };
    expect(CreateFeeSchema.safeParse({ ...base, amount: 0, amountPaid: 0 }).success).toBe(true);
    expect(CreateFeeSchema.safeParse({ ...base, amount: -1, amountPaid: 0 }).success).toBe(false);
  });
});
