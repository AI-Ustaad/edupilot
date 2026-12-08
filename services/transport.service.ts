// services/transport.service.ts
// Transport (feature #8): routes with ordered stops, drivers, student
// assignments and per-trip boarding attendance.
//
// Rules enforced here (not just in the UI):
// - Stop order is the travel order: every route write normalises stops to
//   sequential 1..n (see normalizeStops in types/transport).
// - A student can only be assigned to a stop that belongs to their route.
// - Boarding is deduped per trip: (routeId, tripDate, direction, studentId)
//   has at most one row. Marking again UPDATES that row, never creates a
//   second one — a re-mark / double-tap cannot double-count a child.
// - Boarding requires the student to be assigned to the route being marked.
// - Parent reads go through ParentsService.isParentOf / getChildIds: a
//   parent only ever sees their own children.
// - Reads are pure reads (N21 lesson): no deletes, no fabricated rows.

import { z } from "zod";
import { TransportRouteRepository } from "@/repositories/transport-route.repository";
import { TransportDriverRepository } from "@/repositories/transport-driver.repository";
import { TransportBoardingRepository } from "@/repositories/transport-boarding.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { BusRepository } from "@/repositories/bus.repository";
import { ParentsService } from "@/services/parents.service";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { logger } from "@/lib/logger/logger";
import { normalizeStops } from "@/types/transport";
import type {
  ITransportRouteRepository,
  ITransportDriverRepository,
  ITransportBoardingRepository,
} from "@/interfaces/ITransportFeatureRepository";
import type {
  ITransportService,
  CreateRouteInput,
  CreateDriverInput,
  MarkBoardingInput,
} from "@/interfaces/ITransportService";
import type {
  TransportRoute,
  TransportDriver,
  BoardingRecord,
  BoardingDirection,
  ChildTransport,
} from "@/types/transport";

const stopSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Stop name is required"),
  order: z.number().int().positive().optional(),
  pickupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pickup time must be HH:mm").optional(),
});

const createRouteSchema = z.object({
  name: z.string().min(1, "Route name is required"),
  busId: z.string().nullable().optional(),
  driverId: z.string().nullable().optional(),
  stops: z.array(stopSchema).min(1, "A route needs at least one stop"),
  active: z.boolean().optional(),
});

const updateRouteSchema = createRouteSchema.partial();

const createDriverSchema = z.object({
  name: z.string().min(1, "Driver name is required"),
  phone: z.string().optional(),
  licenseNumber: z.string().optional(),
  busId: z.string().nullable().optional(),
  routeId: z.string().nullable().optional(),
});

const updateDriverSchema = createDriverSchema.partial();

const markBoardingSchema = z.object({
  routeId: z.string().min(1, "Route is required"),
  tripDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Trip date must be YYYY-MM-DD"),
  direction: z.enum(["pickup", "dropoff"]),
  studentId: z.string().min(1, "Student is required"),
  stopId: z.string().nullable().optional(),
  status: z.enum(["boarded", "alighted", "absent"]),
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TransportServiceDeps {
  routeRepo?: ITransportRouteRepository;
  driverRepo?: ITransportDriverRepository;
  boardingRepo?: ITransportBoardingRepository;
  studentRepo?: StudentRepository;
  busRepo?: BusRepository;
  parentsService?: ParentsService;
}

export class TransportService implements ITransportService {
  private audit: AuditService;
  private validation: ValidationService;
  private routeRepo: ITransportRouteRepository;
  private driverRepo: ITransportDriverRepository;
  private boardingRepo: ITransportBoardingRepository;
  private studentRepo: StudentRepository;
  private busRepo: BusRepository;
  private parentsService: ParentsService;

  constructor(deps: TransportServiceDeps = {}) {
    this.routeRepo = deps.routeRepo ?? new TransportRouteRepository();
    this.driverRepo = deps.driverRepo ?? new TransportDriverRepository();
    this.boardingRepo = deps.boardingRepo ?? new TransportBoardingRepository();
    this.studentRepo = deps.studentRepo ?? new StudentRepository();
    this.busRepo = deps.busRepo ?? new BusRepository();
    this.parentsService = deps.parentsService ?? new ParentsService();
    this.audit = new AuditService();
    this.validation = new ValidationService();
  }

  // ── Routes ──────────────────────────────────────────────────────────

  async listRoutes(tenantId: string): Promise<TransportRoute[]> {
    return this.routeRepo.findAll(tenantId);
  }

  async getRoute(id: string, tenantId: string): Promise<TransportRoute | null> {
    return this.routeRepo.findById(id, tenantId);
  }

  async createRoute(data: unknown, tenantId: string, userId?: string): Promise<TransportRoute> {
    const parsed = this.validation.validateOrThrow(createRouteSchema, data) as CreateRouteInput;
    await this.assertDriverExists(parsed.driverId, tenantId);
    await this.assertBusExists(parsed.busId, tenantId);

    const stops = normalizeStops(parsed.stops);
    const id = await this.routeRepo.create(
      { name: parsed.name, busId: parsed.busId ?? null, driverId: parsed.driverId ?? null, stops, active: parsed.active ?? true },
      tenantId
    );
    const route = await this.routeRepo.findById(id, tenantId);
    if (!route) throw new Error("Route created but could not be retrieved");

    // Mirror the link on the driver so driver.routeId stays the source of
    // truth alongside route.driverId. Best-effort: the route is the record.
    if (parsed.driverId) {
      try {
        await this.driverRepo.update(parsed.driverId, { routeId: id } as Partial<TransportDriver>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to mirror route on driver", { metadata: { error: e } });
      }
    }

    await invalidateCache(`transport:routes:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.route_created", userId, tenantId, entityId: id, entityType: "transport_route", metadata: { name: parsed.name, stops: stops.length } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_ROUTE_CREATED, { tenantId, routeId: id, name: parsed.name, createdBy: userId }, tenantId);
    return route;
  }

  async updateRoute(id: string, data: unknown, tenantId: string, userId?: string): Promise<TransportRoute> {
    const parsed = this.validation.validateOrThrow(updateRouteSchema, data) as Partial<CreateRouteInput>;
    const existing = await this.routeRepo.findById(id, tenantId);
    if (!existing) throw new Error("Route not found");
    if (parsed.driverId !== undefined) await this.assertDriverExists(parsed.driverId, tenantId);
    if (parsed.busId !== undefined) await this.assertBusExists(parsed.busId, tenantId);

    const patch: Partial<TransportRoute> = {};
    if (parsed.name !== undefined) patch.name = parsed.name;
    if (parsed.busId !== undefined) patch.busId = parsed.busId;
    if (parsed.driverId !== undefined) patch.driverId = parsed.driverId;
    if (parsed.active !== undefined) patch.active = parsed.active;
    if (parsed.stops) patch.stops = normalizeStops(parsed.stops);
    await this.routeRepo.update(id, patch, tenantId);

    // Keep the driver mirror in sync when the assignment changes.
    if (parsed.driverId !== undefined && parsed.driverId !== existing.driverId) {
      try {
        if (existing.driverId) await this.driverRepo.update(existing.driverId, { routeId: null } as Partial<TransportDriver>, tenantId);
        if (parsed.driverId) await this.driverRepo.update(parsed.driverId, { routeId: id } as Partial<TransportDriver>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to sync driver route mirror", { metadata: { error: e } });
      }
    }

    const updated = await this.routeRepo.findById(id, tenantId);
    if (!updated) throw new Error("Route not found after update");
    await invalidateCache(`transport:routes:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.route_updated", userId, tenantId, entityId: id, entityType: "transport_route", metadata: { updates: parsed } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_ROUTE_UPDATED, { tenantId, routeId: id, updates: parsed, updatedBy: userId }, tenantId);
    return updated;
  }

  async deleteRoute(id: string, tenantId: string, userId?: string): Promise<void> {
    const route = await this.routeRepo.findById(id, tenantId);
    if (!route) return;

    // Unassign every student on this route so no child keeps pointing at a
    // deleted route. Boarding history is kept: past trips stay recorded.
    const assigned = await this.studentRepo.findByTransportRoute(id, tenantId);
    for (const student of assigned) {
      const studentId = student.id;
      if (!studentId) continue;
      try {
        await this.studentRepo.update(studentId, { transportRouteId: null, transportStopId: null } as any, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to unassign student on route delete", { metadata: { error: e, studentId } });
      }
    }
    const routeDriverId = route.driverId;
    if (routeDriverId) {
      try {
        await this.driverRepo.update(routeDriverId, { routeId: null } as Partial<TransportDriver>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to clear driver route on route delete", { metadata: { error: e } });
      }
    }

    await this.routeRepo.delete(id, tenantId);
    await invalidateCache(`transport:routes:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.route_deleted", userId, tenantId, entityId: id, entityType: "transport_route", metadata: { name: route.name } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_ROUTE_DELETED, { tenantId, routeId: id, deletedBy: userId }, tenantId);
  }

  // ── Drivers ─────────────────────────────────────────────────────────

  async listDrivers(tenantId: string): Promise<TransportDriver[]> {
    return this.driverRepo.findAll(tenantId);
  }

  async createDriver(data: unknown, tenantId: string, userId?: string): Promise<TransportDriver> {
    const parsed = this.validation.validateOrThrow(createDriverSchema, data) as CreateDriverInput;
    await this.assertBusExists(parsed.busId, tenantId);
    if (parsed.routeId) {
      const route = await this.routeRepo.findById(parsed.routeId, tenantId);
      if (!route) throw new Error("Route not found");
    }

    const id = await this.driverRepo.create(
      { name: parsed.name, phone: parsed.phone, licenseNumber: parsed.licenseNumber, busId: parsed.busId ?? null, routeId: parsed.routeId ?? null },
      tenantId
    );
    const driver = await this.driverRepo.findById(id, tenantId);
    if (!driver) throw new Error("Driver created but could not be retrieved");

    if (parsed.routeId) {
      try {
        await this.routeRepo.update(parsed.routeId, { driverId: id } as Partial<TransportRoute>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to mirror driver on route", { metadata: { error: e } });
      }
    }

    await invalidateCache(`transport:drivers:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.driver_created", userId, tenantId, entityId: id, entityType: "transport_driver", metadata: { name: parsed.name } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_DRIVER_CREATED, { tenantId, driverId: id, name: parsed.name, createdBy: userId }, tenantId);
    return driver;
  }

  async updateDriver(id: string, data: unknown, tenantId: string, userId?: string): Promise<TransportDriver> {
    const parsed = this.validation.validateOrThrow(updateDriverSchema, data) as Partial<CreateDriverInput>;
    const existing = await this.driverRepo.findById(id, tenantId);
    if (!existing) throw new Error("Driver not found");
    await this.assertBusExists(parsed.busId, tenantId);
    if (parsed.routeId) {
      const route = await this.routeRepo.findById(parsed.routeId, tenantId);
      if (!route) throw new Error("Route not found");
    }

    await this.driverRepo.update(id, parsed as Partial<TransportDriver>, tenantId);
    const newRouteId = parsed.routeId;
    const oldRouteId = existing.routeId;
    if (newRouteId !== undefined && newRouteId !== oldRouteId) {
      try {
        if (oldRouteId) {
          const oldRoute = await this.routeRepo.findById(oldRouteId, tenantId);
          if (oldRoute?.driverId === id) await this.routeRepo.update(oldRouteId, { driverId: null } as Partial<TransportRoute>, tenantId);
        }
        if (newRouteId) await this.routeRepo.update(newRouteId, { driverId: id } as Partial<TransportRoute>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to sync route driver mirror", { metadata: { error: e } });
      }
    }

    const updated = await this.driverRepo.findById(id, tenantId);
    if (!updated) throw new Error("Driver not found after update");
    await invalidateCache(`transport:drivers:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.driver_updated", userId, tenantId, entityId: id, entityType: "transport_driver", metadata: { updates: parsed } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_DRIVER_UPDATED, { tenantId, driverId: id, updates: parsed, updatedBy: userId }, tenantId);
    return updated;
  }

  async deleteDriver(id: string, tenantId: string, userId?: string): Promise<void> {
    const driver = await this.driverRepo.findById(id, tenantId);
    if (!driver) return;
    const driverRouteId = driver.routeId;
    if (driverRouteId) {
      try {
        const route = await this.routeRepo.findById(driverRouteId, tenantId);
        if (route?.driverId === id) await this.routeRepo.update(driverRouteId, { driverId: null } as Partial<TransportRoute>, tenantId);
      } catch (e) {
        logger.error("[TransportService] failed to clear route driver on driver delete", { metadata: { error: e } });
      }
    }
    await this.driverRepo.delete(id, tenantId);
    await invalidateCache(`transport:drivers:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.driver_deleted", userId, tenantId, entityId: id, entityType: "transport_driver", metadata: { name: driver.name } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_DRIVER_DELETED, { tenantId, driverId: id, deletedBy: userId }, tenantId);
  }

  async assignDriverToRoute(driverId: string, routeId: string, tenantId: string, userId?: string): Promise<TransportDriver> {
    const driver = await this.driverRepo.findById(driverId, tenantId);
    if (!driver) throw new Error("Driver not found");
    const route = await this.routeRepo.findById(routeId, tenantId);
    if (!route) throw new Error("Route not found");
    const prevRouteId = driver.routeId;
    if (prevRouteId && prevRouteId !== routeId) {
      const oldRoute = await this.routeRepo.findById(prevRouteId, tenantId);
      if (oldRoute?.driverId === driverId) await this.routeRepo.update(prevRouteId, { driverId: null } as Partial<TransportRoute>, tenantId);
    }
    await this.driverRepo.update(driverId, { routeId } as Partial<TransportDriver>, tenantId);
    await this.routeRepo.update(routeId, { driverId } as Partial<TransportRoute>, tenantId);
    const updated = await this.driverRepo.findById(driverId, tenantId);
    if (!updated) throw new Error("Driver not found after assignment");
    await invalidateCache(`transport:drivers:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.driver_assigned", userId, tenantId, entityId: driverId, entityType: "transport_driver", metadata: { routeId } });
    }
    return updated;
  }

  async assignDriverToBus(driverId: string, busId: string | null, tenantId: string, userId?: string): Promise<TransportDriver> {
    const driver = await this.driverRepo.findById(driverId, tenantId);
    if (!driver) throw new Error("Driver not found");
    await this.assertBusExists(busId, tenantId);
    await this.driverRepo.update(driverId, { busId } as Partial<TransportDriver>, tenantId);
    const updated = await this.driverRepo.findById(driverId, tenantId);
    if (!updated) throw new Error("Driver not found after assignment");
    await invalidateCache(`transport:drivers:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.driver_assigned", userId, tenantId, entityId: driverId, entityType: "transport_driver", metadata: { busId } });
    }
    return updated;
  }

  // ── Student assignment ──────────────────────────────────────────────

  async assignStudent(
    studentId: string,
    routeId: string | null,
    stopId: string | null,
    tenantId: string,
    userId?: string
  ): Promise<void> {
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student) throw new Error("Student not found");

    if (!routeId) {
      await this.studentRepo.update(studentId, { transportRouteId: null, transportStopId: null } as any, tenantId);
      await invalidateCache(`transport:routes:${tenantId}`);
      if (userId) {
        await this.audit.log({ action: "transport.student_unassigned", userId, tenantId, entityId: studentId, entityType: "student", metadata: {} });
      }
      return;
    }

    const route = await this.routeRepo.findById(routeId, tenantId);
    if (!route) throw new Error("Route not found");
    if (stopId && !route.stops.some((s) => s.id === stopId)) {
      throw new Error("Stop does not belong to this route");
    }

    await this.studentRepo.update(studentId, { transportRouteId: routeId, transportStopId: stopId ?? null } as any, tenantId);
    await invalidateCache(`transport:routes:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.student_assigned", userId, tenantId, entityId: studentId, entityType: "student", metadata: { routeId, stopId } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_STUDENT_ASSIGNED, { tenantId, studentId, routeId, stopId, assignedBy: userId }, tenantId);
  }

  async listAssignedStudents(routeId: string, tenantId: string): Promise<any[]> {
    return this.studentRepo.findByTransportRoute(routeId, tenantId);
  }

  // ── Boarding attendance ─────────────────────────────────────────────

  async markBoarding(input: MarkBoardingInput, tenantId: string, userId?: string): Promise<BoardingRecord> {
    const parsed = this.validation.validateOrThrow(markBoardingSchema, input) as MarkBoardingInput;
    if (!DATE_RE.test(parsed.tripDate)) throw new Error("Trip date must be YYYY-MM-DD");

    const route = await this.routeRepo.findById(parsed.routeId, tenantId);
    if (!route) throw new Error("Route not found");
    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) throw new Error("Student not found");
    if ((student as any).transportRouteId !== parsed.routeId) {
      throw new Error("Student is not assigned to this route");
    }
    if (parsed.stopId && !route.stops.some((s) => s.id === parsed.stopId)) {
      throw new Error("Stop does not belong to this route");
    }

    const now = new Date().toISOString();
    // Per-trip dedupe: one row per (route, tripDate, direction, student).
    // A second mark for the same trip updates the row — it never creates a
    // duplicate, so a child cannot be counted boarded twice for one trip.
    const existing = await this.boardingRepo.findByTripStudent(
      parsed.routeId, parsed.tripDate, parsed.direction, parsed.studentId, tenantId
    );
    if (existing) {
      await this.boardingRepo.update(
        existing.id,
        { status: parsed.status, stopId: parsed.stopId ?? existing.stopId ?? null, markedBy: userId ?? existing.markedBy, markedAt: now } as Partial<BoardingRecord>,
        tenantId
      );
      const updated = await this.boardingRepo.findById(existing.id, tenantId);
      if (!updated) throw new Error("Boarding record not found after update");
      return updated;
    }

    const id = await this.boardingRepo.create(
      {
        routeId: parsed.routeId,
        tripDate: parsed.tripDate,
        direction: parsed.direction,
        studentId: parsed.studentId,
        stopId: parsed.stopId ?? (student as any).transportStopId ?? null,
        status: parsed.status,
        markedBy: userId,
        markedAt: now,
      },
      tenantId
    );
    const record = await this.boardingRepo.findById(id, tenantId);
    if (!record) throw new Error("Boarding record created but could not be retrieved");

    await invalidateCache(`transport:boarding:${tenantId}`);
    if (userId) {
      await this.audit.log({ action: "transport.boarding_marked", userId, tenantId, entityId: id, entityType: "transport_boarding", metadata: { routeId: parsed.routeId, tripDate: parsed.tripDate, direction: parsed.direction, studentId: parsed.studentId, status: parsed.status } });
    }
    await eventBus.publish(EVENTS.TRANSPORT_BOARDING_MARKED, { tenantId, routeId: parsed.routeId, tripDate: parsed.tripDate, direction: parsed.direction, studentId: parsed.studentId, status: parsed.status, markedBy: userId }, tenantId);
    return record;
  }

  async listBoarding(
    routeId: string,
    tripDate: string,
    direction: BoardingDirection,
    tenantId: string
  ): Promise<BoardingRecord[]> {
    const rows = await this.boardingRepo.findByRoute(routeId, tenantId);
    return rows
      .filter((r) => r.tripDate === tripDate && r.direction === direction)
      .sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
  }

  // ── Parent-scoped reads ─────────────────────────────────────────────

  async getChildTransport(parentUid: string, studentId: string, tenantId: string): Promise<ChildTransport> {
    const isParent = await this.parentsService.isParentOf(parentUid, studentId, tenantId);
    if (!isParent) throw new Error("Access denied");
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student) throw new Error("Student not found");
    return this.buildChildTransport(student as any, tenantId);
  }

  async listChildrenTransport(parentUid: string, tenantId: string): Promise<ChildTransport[]> {
    const childIds = await this.parentsService.getChildIds(parentUid, tenantId);
    const out: ChildTransport[] = [];
    for (const childId of childIds) {
      const student = await this.studentRepo.findById(childId, tenantId);
      if (!student) continue;
      out.push(await this.buildChildTransport(student as any, tenantId));
    }
    return out;
  }

  private async buildChildTransport(student: any, tenantId: string): Promise<ChildTransport> {
    const route = student.transportRouteId
      ? await this.routeRepo.findById(student.transportRouteId, tenantId)
      : null;
    const stop = route?.stops?.find((s) => s.id === student.transportStopId) ?? null;
    const driver = route?.driverId
      ? await this.driverRepo.findById(route.driverId, tenantId)
      : null;
    const bus = route?.busId ? await this.busRepo.findById(route.busId, tenantId) : null;
    return {
      studentId: student.id,
      studentName: student.fullName ?? "N/A",
      route,
      stop,
      driver,
      busNumber: (bus as any)?.busNumber ?? null,
    };
  }

  // ── Helpers ─────────────────────────────────────────────────────────

  private async assertDriverExists(driverId: string | null | undefined, tenantId: string): Promise<void> {
    if (!driverId) return;
    const driver = await this.driverRepo.findById(driverId, tenantId);
    if (!driver) throw new Error("Driver not found");
  }

  private async assertBusExists(busId: string | null | undefined, tenantId: string): Promise<void> {
    if (!busId) return;
    const bus = await this.busRepo.findById(busId, tenantId);
    if (!bus) throw new Error("Bus not found");
  }
}
