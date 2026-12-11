// T11: DashboardDataRepository owns the dashboard's raw Firestore reads.
import { DashboardDataRepository } from "@/repositories/dashboard-data.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("DashboardDataRepository [T11]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("queries all five collections by tenantId", async () => {
    const adminDb = require("@/lib/firebase-admin").adminDb;
    const seen: string[] = [];
    (adminDb.collection as jest.Mock).mockImplementation((name: string) => {
      seen.push(name);
      return {
        where: jest.fn().mockReturnThis(),
        get: jest.fn().mockResolvedValue({
          docs: [{ id: `${name}-1`, data: () => ({ tenantId: "tenant-1" }) }],
        }),
      };
    });

    const result = await new DashboardDataRepository().getRawCollections("tenant-1");

    expect(seen).toEqual(["students", "staff", "fees", "attendance", "leave_requests"]);
    expect(result.students).toEqual([{ id: "students-1", tenantId: "tenant-1" }]);
    expect(result.staff).toHaveLength(1);
    expect(result.fees).toHaveLength(1);
    expect(result.attendance).toHaveLength(1);
    expect(result.leaves).toHaveLength(1);
  });

  it("a failing collection resolves to [] without failing the others", async () => {
    const adminDb = require("@/lib/firebase-admin").adminDb;
    (adminDb.collection as jest.Mock).mockImplementation((name: string) => ({
      where: jest.fn().mockReturnThis(),
      get: jest.fn(async () => {
        if (name === "fees") throw new Error("index missing");
        return { docs: [{ id: `${name}-1`, data: () => ({}) }] };
      }),
    }));

    const result = await new DashboardDataRepository().getRawCollections("tenant-1");

    expect(result.fees).toEqual([]);
    expect(result.students).toHaveLength(1);
    expect(result.staff).toHaveLength(1);
    expect(result.attendance).toHaveLength(1);
  });
});
