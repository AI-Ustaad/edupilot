import { BaseRepository } from "./base.repository";
import type { BoardingRecord, BoardingDirection } from "@/types/transport";
import type { ITransportBoardingRepository } from "@/interfaces/ITransportFeatureRepository";

// Query discipline (same as AlertDeliveryRepository): Firestore composite
// indexes are only declared for collections that already need them, so this
// repository uses SINGLE-field equality queries only and does the remaining
// filter/sort in memory. A compound where() here would fail in production
// with FAILED_PRECONDITION until an index is deployed.
export class TransportBoardingRepository
  extends BaseRepository<BoardingRecord>
  implements ITransportBoardingRepository
{
  constructor() {
    super("transport_boarding");
  }

  async findByRoute(routeId: string, tenantId: string): Promise<(BoardingRecord & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("routeId", "==", routeId)
      .get();
    const rows = snapshot.docs.map((doc) => ({ ...(doc.data() as BoardingRecord), id: doc.id }));
    return rows.filter((r) => !r.tenantId || r.tenantId === tenantId);
  }

  async findByTripStudent(
    routeId: string,
    tripDate: string,
    direction: BoardingDirection,
    studentId: string,
    tenantId: string
  ): Promise<(BoardingRecord & { id: string }) | null> {
    const rows = await this.findByRoute(routeId, tenantId);
    return (
      rows.find((r) => r.tripDate === tripDate && r.direction === direction && r.studentId === studentId) ?? null
    );
  }

  async findByStudent(studentId: string, tenantId: string): Promise<(BoardingRecord & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("studentId", "==", studentId)
      .get();
    const rows = snapshot.docs.map((doc) => ({ ...(doc.data() as BoardingRecord), id: doc.id }));
    return rows.filter((r) => !r.tenantId || r.tenantId === tenantId);
  }
}
