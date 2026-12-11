// Batch 2 item B — delivery-log "Invalid Date".
// createdAt is a Firestore server timestamp; the repository returned
// it unserialized ({_seconds,_nanoseconds}) and the page did
// new Date(object) -> "Invalid Date". The formatter must handle every
// stored shape and render an honest dash for legacy/missing values.
import { parseStoredDate, formatDateTime } from "@/lib/utils/format-date-time";
import { AlertDeliveryRepository } from "@/repositories/alert-delivery.repository";

const ISO = "2026-12-11T11:20:00.000Z";
const SECONDS = Math.floor(Date.parse(ISO) / 1000);

describe("parseStoredDate / formatDateTime", () => {
  it.each([
    ["ISO string", ISO],
    ["epoch millis", Date.parse(ISO)],
    ["epoch seconds", SECONDS],
    ["Date", new Date(ISO)],
    ["Firestore Timestamp", { toDate: () => new Date(ISO) }],
    ["serialized _seconds", { _seconds: SECONDS, _nanoseconds: 0 }],
    ["serialized seconds", { seconds: SECONDS, nanoseconds: 0 }],
  ])("parses %s", (_label, value) => {
    expect(parseStoredDate(value)?.toISOString()).toBe(ISO);
    expect(formatDateTime(value)).not.toBe("—");
    expect(formatDateTime(value)).not.toContain("Invalid");
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["empty string", ""],
    ["garbage string", "not-a-date"],
    ["empty object", {}],
    ["zero", 0],
    ["NaN", NaN],
  ])("renders a dash for %s (legacy entries), never Invalid Date", (_label, value) => {
    expect(parseStoredDate(value)).toBeNull();
    expect(formatDateTime(value)).toBe("—");
  });
});

describe("AlertDeliveryRepository.listByTenant date mapping", () => {
  function repoWithDocs(docs: { id: string; data: () => any }[]) {
    const repo = new AlertDeliveryRepository();
    (repo as any).db = {
      collection: () => ({
        where: () => ({
          limit: () => ({ get: async () => ({ docs }) }),
        }),
      }),
    };
    return repo;
  }

  it("serializes Firestore timestamps to ISO and sorts newest first", async () => {
    const older = SECONDS - 3600;
    const repo = repoWithDocs([
      {
        id: "old",
        data: () => ({
          tenantId: "t1", type: "test", status: "sent",
          createdAt: { _seconds: older, _nanoseconds: 0 },
        }),
      },
      {
        id: "new",
        data: () => ({
          tenantId: "t1", type: "test", status: "failed",
          createdAt: { toDate: () => new Date(ISO) },
        }),
      },
      {
        id: "legacy",
        data: () => ({ tenantId: "t1", type: "absence", status: "sent" }),
      },
    ]);

    const rows = await repo.listByTenant("t1");

    expect(rows.map((r) => r.id)).toEqual(["new", "old", "legacy"]);
    expect(rows[0].createdAt).toBe(ISO);
    expect(rows[1].createdAt).toBe(new Date(older * 1000).toISOString());
    expect(formatDateTime(rows[0].createdAt)).not.toContain("Invalid");
    expect(formatDateTime(rows[2].createdAt)).toBe("—");
  });
});
