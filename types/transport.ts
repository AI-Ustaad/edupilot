// types/transport.ts
// Transport (feature #8): routes with ordered stops, drivers, student
// assignments and per-trip boarding attendance.
//
// Storage (all tenant-scoped via BaseRepository, same pattern as `buses`):
// - `transport_routes`   — one doc per route, stops embedded in order.
// - `transport_drivers`  — one doc per driver; assigned to a bus/route by id.
// - `transport_boarding` — one doc per (route, tripDate, direction, student).
//   A student can never hold two boarding rows for the same trip: the
//   service upserts on that key (see TransportService.markBoarding).
// - Student assignment lives on the student doc itself, reusing the
//   existing `transportRouteId` field plus `transportStopId`.
//
// The legacy `buses` collection (flat busNumber/route-string/driverName)
// and the single-doc `transport_config` collection are left untouched.

export interface TransportStop {
  /** Client-generated id, stable across reorders (e.g. `stop_<random>`). */
  id: string;
  name: string;
  /** 1-based position on the route. Normalised to 1..n on every write. */
  order: number;
  /** Optional scheduled pickup time, "HH:mm". */
  pickupTime?: string;
}

export interface TransportRoute {
  id: string;
  tenantId: string;
  name: string;
  /** Optional bus from the `buses` fleet (Bus.id). */
  busId?: string | null;
  /** Optional assigned driver (TransportDriver.id). */
  driverId?: string | null;
  /** Stops in travel order; `order` is 1-based and sequential. */
  stops: TransportStop[];
  active?: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export interface TransportDriver {
  id: string;
  tenantId: string;
  name: string;
  phone?: string;
  licenseNumber?: string;
  /** Optional bus from the `buses` fleet (Bus.id). */
  busId?: string | null;
  /** Optional route this driver is assigned to (TransportRoute.id). */
  routeId?: string | null;
  createdAt?: any;
  updatedAt?: any;
}

export type BoardingDirection = "pickup" | "dropoff";
export type BoardingStatus = "boarded" | "alighted" | "absent";

export interface BoardingRecord {
  id: string;
  tenantId: string;
  routeId: string;
  /** Trip date, "YYYY-MM-DD". */
  tripDate: string;
  direction: BoardingDirection;
  studentId: string;
  stopId?: string | null;
  status: BoardingStatus;
  markedBy?: string;
  markedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

/** One student's transport view, as returned to a parent. */
export interface ChildTransport {
  studentId: string;
  studentName: string;
  route: TransportRoute | null;
  stop: TransportStop | null;
  driver: TransportDriver | null;
  /** Bus number of the route's bus, when a fleet bus is linked. */
  busNumber?: string | null;
}

/** Normalise a stop list: sort by `order` (unordered input keeps its
 *  submitted position), then renumber sequentially from 1. Stop order is
 *  the travel order — it must survive round-trips exactly. */
export function normalizeStops(
  stops: Array<{ id?: string; name: string; order?: number; pickupTime?: string }>
): TransportStop[] {
  const withIndex = stops.map((s, i) => ({ ...s, _i: i }));
  withIndex.sort((a, b) => {
    const ao = typeof a.order === "number" ? a.order : a._i;
    const bo = typeof b.order === "number" ? b.order : b._i;
    return ao - bo || a._i - b._i;
  });
  return withIndex.map((s, i) => ({
    id: s.id || `stop_${i + 1}`,
    name: s.name,
    order: i + 1,
    ...(s.pickupTime ? { pickupTime: s.pickupTime } : {}),
  }));
}

/** Trip identity: one boarding row per student per trip. */
export function boardingTripKey(
  routeId: string,
  tripDate: string,
  direction: BoardingDirection,
  studentId: string
): string {
  return `${routeId}|${tripDate}|${direction}|${studentId}`;
}
