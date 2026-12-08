// interfaces/ITransportFeatureRepository.ts
// Repository contracts for feature #8 (routes / drivers / boarding).
// Kept separate from the legacy ITransportRepository, which covers the
// single-doc `transport_config` collection used by TransportRepository.
import type { TransportRoute, TransportDriver, BoardingRecord, BoardingDirection } from "@/types/transport";

export interface ITransportRouteRepository {
  create(data: Omit<TransportRoute, "id" | "tenantId" | "createdAt" | "updatedAt">, tenantId: string): Promise<string>;
  findById(id: string, tenantId: string): Promise<(TransportRoute & { id: string }) | null>;
  findAll(tenantId: string): Promise<(TransportRoute & { id: string })[]>;
  update(id: string, data: Partial<TransportRoute>, tenantId: string): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
}

export interface ITransportDriverRepository {
  create(data: Omit<TransportDriver, "id" | "tenantId" | "createdAt" | "updatedAt">, tenantId: string): Promise<string>;
  findById(id: string, tenantId: string): Promise<(TransportDriver & { id: string }) | null>;
  findAll(tenantId: string): Promise<(TransportDriver & { id: string })[]>;
  update(id: string, data: Partial<TransportDriver>, tenantId: string): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
}

export interface ITransportBoardingRepository {
  create(data: Omit<BoardingRecord, "id" | "tenantId" | "createdAt" | "updatedAt">, tenantId: string): Promise<string>;
  findById(id: string, tenantId: string): Promise<(BoardingRecord & { id: string }) | null>;
  update(id: string, data: Partial<BoardingRecord>, tenantId: string): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
  /** All boarding rows for one route (single-field query; callers filter the trip in memory). */
  findByRoute(routeId: string, tenantId: string): Promise<(BoardingRecord & { id: string })[]>;
  /** The single row for one student on one trip, if it exists. */
  findByTripStudent(
    routeId: string,
    tripDate: string,
    direction: BoardingDirection,
    studentId: string,
    tenantId: string
  ): Promise<(BoardingRecord & { id: string }) | null>;
  /** All boarding rows for one student (single-field query; callers filter in memory). */
  findByStudent(studentId: string, tenantId: string): Promise<(BoardingRecord & { id: string })[]>;
}
