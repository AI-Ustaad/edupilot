// N21 (26 Nov audit) — Buses fleet showed "No buses found." on arrival and
// the 24 Nov fleet data never came back, while add/delete worked.
// Root cause: BusService.getAll was not a pure read. On every list read it
// (a) DELETED any bus with id bYubkoGC / AtlwmG7Z or busNumber "C1-TEST-01"
// (the same delete-on-read defect as N29 homework, which wiped the 24 Nov
// fleet data the moment the page loaded), and (b) FABRICATED three
// GHS-01/02/03 buses with invented drivers/phones and persisted them when
// the fleet was empty. The fleet is genuinely empty — no real buses exist,
// only test data ever did — so an empty list is the honest answer. getAll
// must return exactly what the repository holds and write nothing.
// Test-data cleanup belongs in the explicit admin clean-stuck-data route,
// never in a GET.
import { BusService } from "@/services/bus.service";

jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

describe("BusService.getAll — N21 (pure read)", () => {
  const tenantId = "tenant_ghs_sahiwal";

  const makeService = (findAllResult: any[]) => {
    const mockRepo: any = {
      findAll: jest.fn().mockResolvedValue(findAllResult),
      create: jest.fn().mockResolvedValue("new-bus-id"),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    return { mockRepo, service: new BusService(mockRepo) };
  };

  test("returns every stored bus, including the old hardcoded test identifiers, and deletes nothing", async () => {
    const stored = [
      { id: "bYubkoGC", busNumber: "BUS-101", route: "Main Road", tenantId },
      { id: "AtlwmG7Z", busNumber: "BUS-102", route: "Town Route", tenantId },
      { id: "bus_test_01", busNumber: "C1-TEST-01", route: "Test Route", tenantId },
      { id: "bus_real", busNumber: "GHS-10", route: "College Chowk", tenantId },
    ];
    const { mockRepo, service } = makeService(stored);

    const buses = await service.getAll(tenantId);

    expect(mockRepo.findAll).toHaveBeenCalledWith(tenantId);
    expect(mockRepo.delete).not.toHaveBeenCalled();
    expect(mockRepo.create).not.toHaveBeenCalled();
    expect(buses).toEqual(stored);
  });

  test("returns an honest empty list when the fleet is empty — no invented GHS-01/02/03 buses", async () => {
    const { mockRepo, service } = makeService([]);

    const buses = await service.getAll(tenantId);

    expect(buses).toEqual([]);
    expect(mockRepo.create).not.toHaveBeenCalled();
    expect(mockRepo.delete).not.toHaveBeenCalled();
    expect(buses.some((b: any) => ["GHS-01", "GHS-02", "GHS-03"].includes(b.busNumber))).toBe(false);
  });

  test("a second read returns the same list (reads are stable, not destructive)", async () => {
    const stored = [{ id: "bus_1", busNumber: "BUS-201", route: "North Route", tenantId }];
    const { mockRepo, service } = makeService(stored);

    const first = await service.getAll(tenantId);
    const second = await service.getAll(tenantId);

    expect(first).toEqual(stored);
    expect(second).toEqual(stored);
    expect(mockRepo.delete).not.toHaveBeenCalled();
    expect(mockRepo.create).not.toHaveBeenCalled();
  });
});
