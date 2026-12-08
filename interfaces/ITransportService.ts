import type {
  TransportRoute,
  TransportDriver,
  BoardingRecord,
  BoardingDirection,
  BoardingStatus,
  ChildTransport,
} from "@/types/transport";

export interface CreateRouteInput {
  name: string;
  busId?: string | null;
  driverId?: string | null;
  stops: Array<{ id?: string; name: string; order?: number; pickupTime?: string }>;
  active?: boolean;
}

export interface CreateDriverInput {
  name: string;
  phone?: string;
  licenseNumber?: string;
  busId?: string | null;
  routeId?: string | null;
}

export interface MarkBoardingInput {
  routeId: string;
  tripDate: string;
  direction: BoardingDirection;
  studentId: string;
  stopId?: string | null;
  status: BoardingStatus;
}

export interface ITransportService {
  listRoutes(tenantId: string): Promise<TransportRoute[]>;
  getRoute(id: string, tenantId: string): Promise<TransportRoute | null>;
  createRoute(data: unknown, tenantId: string, userId?: string): Promise<TransportRoute>;
  updateRoute(id: string, data: unknown, tenantId: string, userId?: string): Promise<TransportRoute>;
  deleteRoute(id: string, tenantId: string, userId?: string): Promise<void>;

  listDrivers(tenantId: string): Promise<TransportDriver[]>;
  createDriver(data: unknown, tenantId: string, userId?: string): Promise<TransportDriver>;
  updateDriver(id: string, data: unknown, tenantId: string, userId?: string): Promise<TransportDriver>;
  deleteDriver(id: string, tenantId: string, userId?: string): Promise<void>;
  assignDriverToRoute(driverId: string, routeId: string, tenantId: string, userId?: string): Promise<TransportDriver>;
  assignDriverToBus(driverId: string, busId: string | null, tenantId: string, userId?: string): Promise<TransportDriver>;

  assignStudent(
    studentId: string,
    routeId: string | null,
    stopId: string | null,
    tenantId: string,
    userId?: string
  ): Promise<void>;
  listAssignedStudents(routeId: string, tenantId: string): Promise<any[]>;

  /** Idempotent per trip: a second mark for the same student+trip updates the row, never creates a second one. */
  markBoarding(input: MarkBoardingInput, tenantId: string, userId?: string): Promise<BoardingRecord>;
  listBoarding(
    routeId: string,
    tripDate: string,
    direction: BoardingDirection,
    tenantId: string
  ): Promise<BoardingRecord[]>;

  /** Parent-scoped: throws "Access denied" unless parentUid is the parent of studentId. */
  getChildTransport(parentUid: string, studentId: string, tenantId: string): Promise<ChildTransport>;
  listChildrenTransport(parentUid: string, tenantId: string): Promise<ChildTransport[]>;
}
