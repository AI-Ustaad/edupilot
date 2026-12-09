// Transport (feature #8): routes with ordered stops, drivers, student
// assignment and per-trip boarding attendance — service-level tests.
// Repos are injected mocks (same pattern as parent-alert.service.test.ts);
// AuditService / cache / eventBus are module-mocked (same as
// bus.service.test.ts). No Firestore, no network, no live data.
import { TransportService } from "@/services/transport.service";
import { normalizeStops } from "@/types/transport";

jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const TENANT = "tenant_ghs_sahiwal";

const routeFixture = {
  id: "route-1",
  tenantId: TENANT,
  name: "Route A",
  busId: "bus-1",
  driverId: "driver-1",
  stops: [
    { id: "stop-1", name: "College Chowk", order: 1, pickupTime: "07:00" },
    { id: "stop-2", name: "Main Bazaar", order: 2, pickupTime: "07:15" },
    { id: "stop-3", name: "School Gate", order: 3 },
  ],
  active: true,
};

const driverFixture = {
  id: "driver-1",
  tenantId: TENANT,
  name: "Ahmed Khan",
  phone: "03001234567",
  licenseNumber: "LIC-1",
  busId: "bus-1",
  routeId: "route-1",
};

const studentFixture = (overrides: any = {}) => ({
  id: "student-1",
  fullName: "Ali Ahmed",
  classGrade: "1",
  section: "A",
  transportRouteId: "route-1",
  transportStopId: "stop-1",
  tenantId: TENANT,
  ...overrides,
});

function makeDeps(overrides: any = {}) {
  const routeRepo: any = {
    create: jest.fn().mockResolvedValue("route-1"),
    findById: jest.fn().mockResolvedValue({ ...routeFixture }),
    findAll: jest.fn().mockResolvedValue([{ ...routeFixture }]),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const driverRepo: any = {
    create: jest.fn().mockResolvedValue("driver-1"),
    findById: jest.fn().mockResolvedValue({ ...driverFixture }),
    findAll: jest.fn().mockResolvedValue([{ ...driverFixture }]),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const boardingRepo: any = {
    create: jest.fn().mockResolvedValue("boarding-1"),
    findById: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    findByRoute: jest.fn().mockResolvedValue([]),
    findByTripStudent: jest.fn().mockResolvedValue(null),
    findByStudent: jest.fn().mockResolvedValue([]),
  };
  const studentRepo: any = {
    findById: jest.fn().mockImplementation(async (id: string) => (id === "student-1" ? studentFixture() : null)),
    update: jest.fn().mockResolvedValue(undefined),
    findByTransportRoute: jest.fn().mockResolvedValue([studentFixture()]),
    batchFindByIds: jest.fn().mockResolvedValue([studentFixture()]),
  };
  const busRepo: any = {
    findById: jest.fn().mockResolvedValue({ id: "bus-1", busNumber: "GHS-10", tenantId: TENANT }),
  };
  const parentsService: any = {
    isParentOf: jest.fn().mockResolvedValue(true),
    getChildIds: jest.fn().mockResolvedValue(["student-1"]),
  };
  const deps = { routeRepo, driverRepo, boardingRepo, studentRepo, busRepo, parentsService, ...overrides };
  return { ...deps, service: new TransportService(deps) };
}

describe("normalizeStops — stop ordering", () => {
  test("sorts out-of-order input into travel order and renumbers 1..n", () => {
    const stops = normalizeStops([
      { id: "c", name: "School Gate", order: 3 },
      { id: "a", name: "College Chowk", order: 1, pickupTime: "07:00" },
      { id: "b", name: "Main Bazaar", order: 2 },
    ]);
    expect(stops.map((s) => s.name)).toEqual(["College Chowk", "Main Bazaar", "School Gate"]);
    expect(stops.map((s) => s.order)).toEqual([1, 2, 3]);
    expect(stops[0].pickupTime).toBe("07:00");
  });

  test("gaps and duplicates in order collapse to a clean 1..n sequence", () => {
    const stops = normalizeStops([
      { name: "First", order: 5 },
      { name: "Second", order: 5 },
      { name: "Third", order: 9 },
    ]);
    expect(stops.map((s) => s.order)).toEqual([1, 2, 3]);
    // Stable: equal orders keep their submitted relative order.
    expect(stops.map((s) => s.name)).toEqual(["First", "Second", "Third"]);
  });

  test("stops without an order keep their submitted position", () => {
    const stops = normalizeStops([{ name: "A" }, { name: "B" }, { name: "C" }]);
    expect(stops.map((s) => s.name)).toEqual(["A", "B", "C"]);
    expect(stops.map((s) => s.order)).toEqual([1, 2, 3]);
  });
});

describe("TransportService routes", () => {
  test("createRoute stores stops in normalised order and mirrors the driver link", async () => {
    const { service, routeRepo, driverRepo } = makeDeps();
    const route = await service.createRoute(
      {
        name: "Route B",
        busId: "bus-1",
        driverId: "driver-1",
        stops: [
          { name: "School Gate", order: 2 },
          { name: "College Chowk", order: 1 },
        ],
      },
      TENANT,
      "admin-1"
    );
    expect(routeRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Route B",
        stops: [
          expect.objectContaining({ name: "College Chowk", order: 1 }),
          expect.objectContaining({ name: "School Gate", order: 2 }),
        ],
      }),
      TENANT
    );
    expect(driverRepo.update).toHaveBeenCalledWith("driver-1", { routeId: "route-1" }, TENANT);
    expect(route.id).toBe("route-1");
  });

  test("createRoute rejects a route with no stops", async () => {
    const { service } = makeDeps();
    await expect(service.createRoute({ name: "Empty", stops: [] }, TENANT)).rejects.toThrow(/at least one stop/i);
  });

  test("createRoute rejects an unknown driver", async () => {
    const { service, driverRepo } = makeDeps();
    driverRepo.findById.mockResolvedValue(null);
    await expect(
      service.createRoute({ name: "Route B", driverId: "nope", stops: [{ name: "A" }] }, TENANT)
    ).rejects.toThrow("Driver not found");
  });

  test("updateRoute re-normalises a reordered stop list", async () => {
    const { service, routeRepo } = makeDeps();
    await service.updateRoute(
      "route-1",
      { stops: [{ id: "stop-3", name: "School Gate", order: 1 }, { id: "stop-1", name: "College Chowk", order: 2 }] },
      TENANT
    );
    expect(routeRepo.update).toHaveBeenCalledWith(
      "route-1",
      expect.objectContaining({
        stops: [
          expect.objectContaining({ name: "School Gate", order: 1 }),
          expect.objectContaining({ name: "College Chowk", order: 2 }),
        ],
      }),
      TENANT
    );
  });

  test("deleteRoute unassigns its students and clears the driver mirror", async () => {
    const { service, studentRepo, driverRepo, routeRepo } = makeDeps();
    await service.deleteRoute("route-1", TENANT, "admin-1");
    expect(studentRepo.update).toHaveBeenCalledWith(
      "student-1",
      { transportRouteId: null, transportStopId: null },
      TENANT
    );
    expect(driverRepo.update).toHaveBeenCalledWith("driver-1", { routeId: null }, TENANT);
    expect(routeRepo.delete).toHaveBeenCalledWith("route-1", TENANT);
  });
});

describe("TransportService drivers", () => {
  test("assignDriverToRoute links both sides (driver.routeId + route.driverId)", async () => {
    const { service, driverRepo, routeRepo } = makeDeps();
    const driver = await service.assignDriverToRoute("driver-1", "route-1", TENANT, "admin-1");
    expect(driverRepo.update).toHaveBeenCalledWith("driver-1", { routeId: "route-1" }, TENANT);
    expect(routeRepo.update).toHaveBeenCalledWith("route-1", { driverId: "driver-1" }, TENANT);
    expect(driver.id).toBe("driver-1");
  });

  test("assignDriverToRoute rejects an unknown route", async () => {
    const { service, routeRepo } = makeDeps();
    routeRepo.findById.mockResolvedValue(null);
    await expect(service.assignDriverToRoute("driver-1", "route-x", TENANT)).rejects.toThrow("Route not found");
  });

  test("deleteDriver clears the route's driverId", async () => {
    const { service, routeRepo, driverRepo } = makeDeps();
    await service.deleteDriver("driver-1", TENANT, "admin-1");
    expect(routeRepo.update).toHaveBeenCalledWith("route-1", { driverId: null }, TENANT);
    expect(driverRepo.delete).toHaveBeenCalledWith("driver-1", TENANT);
  });
});

describe("TransportService student assignment", () => {
  test("assigns a student to a stop that belongs to the route", async () => {
    const { service, studentRepo } = makeDeps();
    await service.assignStudent("student-1", "route-1", "stop-2", TENANT, "admin-1");
    expect(studentRepo.update).toHaveBeenCalledWith(
      "student-1",
      { transportRouteId: "route-1", transportStopId: "stop-2" },
      TENANT
    );
  });

  test("rejects a stop that does not belong to the route", async () => {
    const { service, studentRepo } = makeDeps();
    await expect(service.assignStudent("student-1", "route-1", "stop-other-route", TENANT)).rejects.toThrow(
      "Stop does not belong to this route"
    );
    expect(studentRepo.update).not.toHaveBeenCalled();
  });

  test("rejects assignment to an unknown route", async () => {
    const { service, routeRepo } = makeDeps();
    routeRepo.findById.mockResolvedValue(null);
    await expect(service.assignStudent("student-1", "route-x", null, TENANT)).rejects.toThrow("Route not found");
  });

  test("rejects assignment of an unknown student", async () => {
    const { service } = makeDeps();
    await expect(service.assignStudent("ghost", "route-1", null, TENANT)).rejects.toThrow("Student not found");
  });

  test("unassign (routeId null) clears both transport fields", async () => {
    const { service, studentRepo } = makeDeps();
    await service.assignStudent("student-1", null, null, TENANT, "admin-1");
    expect(studentRepo.update).toHaveBeenCalledWith(
      "student-1",
      { transportRouteId: null, transportStopId: null },
      TENANT
    );
  });
});

describe("TransportService boarding attendance", () => {
  const markInput = {
    routeId: "route-1",
    tripDate: "2026-12-08",
    direction: "pickup" as const,
    studentId: "student-1",
    stopId: "stop-1",
    status: "boarded" as const,
  };

  test("records a boarding row for an assigned student", async () => {
    const { service, boardingRepo } = makeDeps();
    boardingRepo.findById.mockResolvedValue({
      id: "boarding-1",
      tenantId: TENANT,
      ...markInput,
      markedBy: "admin-1",
    });
    const record = await service.markBoarding(markInput, TENANT, "admin-1");
    expect(boardingRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ routeId: "route-1", tripDate: "2026-12-08", direction: "pickup", studentId: "student-1", status: "boarded" }),
      TENANT
    );
    expect(record.id).toBe("boarding-1");
  });

  test("per-trip dedupe: a second mark for the same trip updates the row, never creates a second one", async () => {
    const { service, boardingRepo } = makeDeps();
    const existing = { id: "boarding-1", tenantId: TENANT, ...markInput, markedBy: "admin-1" };
    boardingRepo.findByTripStudent.mockResolvedValue(existing);
    boardingRepo.findById.mockResolvedValue({ ...existing, status: "alighted" });

    const record = await service.markBoarding({ ...markInput, status: "alighted" }, TENANT, "admin-1");

    expect(boardingRepo.create).not.toHaveBeenCalled();
    expect(boardingRepo.update).toHaveBeenCalledWith(
      "boarding-1",
      expect.objectContaining({ status: "alighted" }),
      TENANT
    );
    expect(record.status).toBe("alighted");
  });

  test("a different trip (other date / direction) creates a new row", async () => {
    const { service, boardingRepo } = makeDeps();
    boardingRepo.findById.mockResolvedValue({ id: "boarding-2", tenantId: TENANT, ...markInput, direction: "dropoff" });
    await service.markBoarding({ ...markInput, direction: "dropoff" }, TENANT, "admin-1");
    expect(boardingRepo.findByTripStudent).toHaveBeenCalledWith("route-1", "2026-12-08", "dropoff", "student-1", TENANT);
    expect(boardingRepo.create).toHaveBeenCalledTimes(1);
  });

  test("rejects boarding for a student not assigned to the route", async () => {
    const { service, boardingRepo, studentRepo } = makeDeps();
    studentRepo.findById.mockResolvedValue(studentFixture({ transportRouteId: "route-other" }));
    await expect(service.markBoarding(markInput, TENANT, "admin-1")).rejects.toThrow("Student is not assigned to this route");
    expect(boardingRepo.create).not.toHaveBeenCalled();
  });

  test("rejects a bad trip date", async () => {
    const { service } = makeDeps();
    await expect(service.markBoarding({ ...markInput, tripDate: "08-12-2026" }, TENANT)).rejects.toThrow();
  });

  test("listBoarding returns only the requested trip, sorted by student", async () => {
    const { service, boardingRepo } = makeDeps();
    boardingRepo.findByRoute.mockResolvedValue([
      { id: "b1", routeId: "route-1", tripDate: "2026-12-08", direction: "pickup", studentId: "student-2" },
      { id: "b2", routeId: "route-1", tripDate: "2026-12-08", direction: "dropoff", studentId: "student-1" },
      { id: "b3", routeId: "route-1", tripDate: "2026-12-07", direction: "pickup", studentId: "student-1" },
      { id: "b4", routeId: "route-1", tripDate: "2026-12-08", direction: "pickup", studentId: "student-1" },
    ]);
    const rows = await service.listBoarding("route-1", "2026-12-08", "pickup", TENANT);
    expect(rows.map((r) => r.id)).toEqual(["b4", "b1"]);
  });
});

describe("TransportService parent scoping", () => {
  test("getChildTransport returns route + stop + driver + bus for the parent's own child", async () => {
    const { service } = makeDeps();
    const child = await service.getChildTransport("parent-1", "student-1", TENANT);
    expect(child.studentId).toBe("student-1");
    expect(child.studentName).toBe("Ali Ahmed");
    expect(child.route?.name).toBe("Route A");
    expect(child.stop?.name).toBe("College Chowk");
    expect(child.driver?.name).toBe("Ahmed Khan");
    expect(child.busNumber).toBe("GHS-10");
  });

  test("getChildTransport denies a parent asking for another family's child — before any student read", async () => {
    const { service, parentsService, studentRepo, routeRepo } = makeDeps();
    parentsService.isParentOf.mockResolvedValue(false);
    await expect(service.getChildTransport("parent-1", "student-1", TENANT)).rejects.toThrow("Access denied");
    expect(studentRepo.findById).not.toHaveBeenCalled();
    expect(routeRepo.findById).not.toHaveBeenCalled();
  });

  test("listChildrenTransport returns only the caller's linked children", async () => {
    const { service, parentsService, studentRepo } = makeDeps();
    parentsService.getChildIds.mockResolvedValue(["student-1", "ghost-child"]);
    studentRepo.findById.mockImplementation(async (id: string) => (id === "student-1" ? studentFixture() : null));
    const children = await service.listChildrenTransport("parent-1", TENANT);
    expect(children).toHaveLength(1);
    expect(children[0].studentId).toBe("student-1");
    expect(parentsService.getChildIds).toHaveBeenCalledWith("parent-1", TENANT);
  });

  test("a child with no transport still resolves, with null route/stop/driver", async () => {
    const { service, studentRepo } = makeDeps();
    studentRepo.findById.mockResolvedValue(studentFixture({ transportRouteId: null, transportStopId: null }));
    const child = await service.getChildTransport("parent-1", "student-1", TENANT);
    expect(child.route).toBeNull();
    expect(child.stop).toBeNull();
    expect(child.driver).toBeNull();
  });
});
