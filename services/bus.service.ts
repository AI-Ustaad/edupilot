// services/bus.service.ts
import { BusRepository } from "@/repositories/bus.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { z } from "zod";
import type { IBusRepository } from "@/interfaces/IBusRepository";
import type { Bus } from "@/types/bus";
import type { IBusService } from "@/interfaces/IBusService";

const createBusSchema = z.object({
  busNumber: z.string().min(1, "Bus number is required"),
  route: z.string().min(1, "Route is required"),
  driverName: z.string().optional(),
  driverContact: z.string().optional(),
  capacity: z.number().positive().optional(),
});

const updateBusSchema = createBusSchema.partial();

export class BusService implements IBusService {
  private audit: AuditService;
  private validation: ValidationService;

  constructor(private repo: IBusRepository = new BusRepository()) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
  }

  async create(data: unknown, tenantId: string, userId?: string): Promise<Bus> {
    const parsed = this.validation.validateOrThrow(createBusSchema, data);

    const createData = { ...parsed, tenantId } as Omit<Bus, "id" | "createdAt" | "updatedAt">;
    const id = await this.repo.create(createData, tenantId);
    const bus = await this.repo.findById(id, tenantId);
    if (!bus) throw new Error("Bus created but could not be retrieved");

    await invalidateCache(`buses:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "bus.created",
        userId,
        tenantId,
        entityId: id,
        entityType: "bus",
        metadata: { busNumber: parsed.busNumber, route: parsed.route },
      });
    }

    await eventBus.publish(EVENTS.BUS_CREATED, {
      tenantId,
      busId: id,
      busNumber: parsed.busNumber,
      route: parsed.route,
      createdBy: userId,
    }, tenantId);

    return bus as Bus;
  }

  // N21 — a list read must be a pure read. getAll used to (a) DELETE buses
  // matching hardcoded test identifiers (bYubkoGC / AtlwmG7Z / "C1-TEST-01")
  // on every read — the same delete-on-read defect as N29 (homework) — which
  // wiped the 24 Nov fleet data the moment the page loaded, and (b) FABRICATE
  // three GHS-01/02/03 buses with invented drivers/phones and persist them
  // when the fleet was empty. The fleet is genuinely empty (no real buses
  // exist; only test data ever did), so an empty list is the honest answer.
  // Test-data cleanup belongs in the explicit admin clean-stuck-data route,
  // never in a GET.
  async getAll(tenantId: string): Promise<Bus[]> {
    return (await this.repo.findAll(tenantId)) as (Bus & { id: string })[];
  }

  async getById(id: string, tenantId: string): Promise<Bus | null> {
    return this.repo.findById(id, tenantId);
  }

  async update(id: string, data: unknown, tenantId: string, userId?: string): Promise<Bus> {
    const parsed = this.validation.validateOrThrow(updateBusSchema, data);

    await this.repo.update(id, parsed, tenantId);
    const updated = await this.repo.findById(id, tenantId);
    if (!updated) throw new Error("Bus not found after update");

    await invalidateCache(`buses:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "bus.updated",
        userId,
        tenantId,
        entityId: id,
        entityType: "bus",
        metadata: { updates: parsed },
      });
    }

    await eventBus.publish(EVENTS.BUS_UPDATED, {
      tenantId,
      busId: id,
      updates: parsed,
      updatedBy: userId,
    }, tenantId);

    return updated as Bus;
  }

  async delete(id: string, tenantId: string, userId?: string): Promise<void> {
    const bus = await this.repo.findById(id, tenantId);
    await this.repo.delete(id, tenantId);

    await invalidateCache(`buses:${tenantId}`);

    if (userId) {
      await this.audit.log({
        action: "bus.deleted",
        userId,
        tenantId,
        entityId: id,
        entityType: "bus",
        metadata: { busNumber: (bus as any)?.busNumber },
      });
    }

    await eventBus.publish(EVENTS.BUS_DELETED, {
      tenantId,
      busId: id,
      deletedBy: userId,
    }, tenantId);
  }
}
