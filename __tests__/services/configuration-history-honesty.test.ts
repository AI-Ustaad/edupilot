// Batch 4 item 1: fabricated configuration-history auto-backfill removed.
//
// getConfigurationHistoryViewModel used to invent "canonical versions
// 1–5" (fabricated reasons/dates, createdBy "System Principal") when
// stored history was empty AND write them to Firestore on a GET.
// Those docs already exist in production (v_1_<tenantId>…v_5_<tenantId>);
// they are excluded at read time pending owner-approved deletion.
// Real stored docs (flat and nested shapes) pass through with their
// real fields; nothing is invented for missing fields.
import { ConfigurationService } from "@/services/configuration.service";
import { mapHistory } from "@/lib/mappers/history.mapper";

const TENANT = "tenant-honesty";

function serviceWithHistory(docs: any[]) {
  const repoMock: any = {
    getConfigurationHistory: jest.fn().mockResolvedValue(docs),
    addHistoryEntries: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ConfigurationService(
    repoMock,
    { getConfiguration: jest.fn() } as any,
    { checkHealth: jest.fn() } as any,
    undefined as any,
    undefined as any,
    {} as any
  );
  return { service, repoMock };
}

const fabricated = (n: number) => ({
  id: `v_${n}_${TENANT}`,
  versionNumber: n,
  version: { number: n, reason: "Invented", createdBy: "System Principal", createdAt: "2026-11-15T09:00:00.000Z" },
  reason: "Invented",
  createdBy: "System Principal",
  createdAt: "2026-11-15T09:00:00.000Z",
});

describe("configuration history honesty (batch 4 item 1)", () => {
  it("empty history returns [] and no repo write is called on GET", async () => {
    const { service, repoMock } = serviceWithHistory([]);
    await expect(service.getConfigurationHistoryViewModel(TENANT)).resolves.toEqual([]);
    expect(repoMock.addHistoryEntries).not.toHaveBeenCalled();
  });

  it("already-written fabricated canonical docs are excluded at read time", async () => {
    const { service } = serviceWithHistory([1, 2, 3, 4, 5].map(fabricated));
    await expect(service.getConfigurationHistoryViewModel(TENANT)).resolves.toEqual([]);
  });

  it("real docs survive alongside fabricated ones; lookalikes are kept", async () => {
    const realFlat = {
      id: "v_6",
      versionNumber: 6,
      reason: "Sections updated by admin",
      createdBy: "admin-uid-1",
      createdAt: "2026-12-10T10:00:00.000Z",
    };
    // Same id pattern but a real author — not the fabricated pattern.
    const lookalike = { ...fabricated(3), createdBy: "admin-uid-1", version: { number: 3, reason: "Real", createdBy: "admin-uid-1", createdAt: "2026-12-01T10:00:00.000Z" }, reason: "Real" };
    // System Principal but different id — not the canonical pattern.
    const otherSystem = { id: "v_9_other", versionNumber: 9, reason: "Migration", createdBy: "System Principal", createdAt: "2026-12-02T10:00:00.000Z" };
    const { service } = serviceWithHistory([fabricated(5), realFlat, lookalike, otherSystem, fabricated(1)]);

    const result = await service.getConfigurationHistoryViewModel(TENANT);
    expect(result.map((r) => r.id)).toEqual(["v_9_other", "v_6", "v_3_tenant-honesty"]);
    const flat = result.find((r) => r.id === "v_6")!;
    expect(flat.versionLabel).toBe("Version 6");
    expect(flat.reason).toBe("Sections updated by admin");
    expect(flat.createdBy).toBe("admin-uid-1");
    expect(flat.formattedDate).toBe("December 10, 2026");
  });

  it("nested version docs map with real fields", async () => {
    const { service } = serviceWithHistory([
      { id: "snap1", version: { number: 2, reason: "Curriculum update", createdBy: "admin-uid-2", createdAt: "2026-12-05T08:30:00.000Z" } },
    ]);
    const [entry] = await service.getConfigurationHistoryViewModel(TENANT);
    expect(entry.versionNumber).toBe(2);
    expect(entry.versionLabel).toBe("Version 2");
    expect(entry.reason).toBe("Curriculum update");
    expect(entry.createdBy).toBe("admin-uid-2");
    expect(entry.formattedDate).toBe("December 5, 2026");
  });

  it("missing fields are honest, never invented", () => {
    const [entry] = mapHistory([{ id: "bare" }]);
    expect(entry.versionNumber).toBe(0);
    expect(entry.versionLabel).toBe("Version not recorded");
    expect(entry.reason).toBe("");
    expect(entry.createdBy).toBe("");
    expect(entry.createdAt).toBe("");
    expect(entry.formattedDate).toBe("Not recorded");
  });

  it("invalid stored date renders Not recorded, not today", () => {
    const [entry] = mapHistory([{ id: "x", versionNumber: 1, reason: "r", createdBy: "a", createdAt: "not-a-date" }]);
    expect(entry.formattedDate).toBe("Not recorded");
    expect(entry.createdAt).toBe("");
  });
});
