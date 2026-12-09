import { BaseRepository } from "./base.repository";
import type {
  IStaffAttendanceRepository,
  StaffAttendanceInput,
  StaffAttendanceRecord,
} from "@/interfaces/IStaffAttendanceRepository";

export class StaffAttendanceRepository
  extends BaseRepository<StaffAttendanceRecord>
  implements IStaffAttendanceRepository
{
  constructor() {
    super("staff_attendance");
  }

  async findByTenantAndDate(
    tenantId: string,
    date: string
  ): Promise<(StaffAttendanceRecord & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("date", "==", date)
      .get();
    return snapshot.docs.map(
      (doc) => ({ id: doc.id, ...doc.data() } as StaffAttendanceRecord & { id: string })
    );
  }

  async saveBatch(
    tenantId: string,
    records: StaffAttendanceInput[],
    markedBy: string
  ): Promise<void> {
    if (records.length === 0) return;
    const batch = this.db.batch();
    const now = new Date().toISOString();
    for (const item of records) {
      const docId = `${item.staffId}_${item.date}`;
      const docRef = this.db.collection(this.collectionName).doc(docId);
      batch.set(
        docRef,
        {
          tenantId,
          staffId: item.staffId,
          staffName: item.staffName,
          date: item.date,
          status: item.status,
          remarks: item.remarks,
          markedBy,
          updatedAt: now,
          createdAt: item.createdAt || now,
        },
        { merge: true }
      );
    }
    await batch.commit();
  }
}
