// interfaces/IDashboardDataRepository.ts
// T11: the dashboard's raw Firestore reads live here, not in
// DashboardService. Each collection is fetched with the exact tenantId-only
// query the service previously ran inline; a failing collection resolves
// to [] (as the old per-query .catch(() => empty) did).
// Raw Firestore documents as the dashboard aggregation reads them. The
// index signature matches the existing document types in this codebase
// (e.g. FeeStructureDocument) — the aggregation helpers read arbitrary
// fields off these documents.
export type DashboardRawDoc = { id: string; [key: string]: any };

export interface DashboardRawCollections {
  students: DashboardRawDoc[];
  staff: DashboardRawDoc[];
  fees: DashboardRawDoc[];
  attendance: DashboardRawDoc[];
  /** Approved-leave source for the On Leave count; optional so older
   *  test doubles without it still satisfy the interface. */
  leaves?: DashboardRawDoc[];
}

export interface IDashboardDataRepository {
  getRawCollections(tenantId: string): Promise<DashboardRawCollections>;
}
