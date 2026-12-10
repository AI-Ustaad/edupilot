// interfaces/IStaffAttendanceRepository.ts
// T11: staff-attendance Firestore access lives here, not in the route.
// The route only shapes the HTTP payload; this repository owns the
// `staff_attendance` collection (doc id `${staffId}_${date}`).
export interface StaffAttendanceRecord {
  id?: string;
  tenantId: string;
  staffId: string;
  staffName: string;
  date: string;
  status: string;
  remarks: string;
  markedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffAttendanceInput {
  staffId: string;
  staffName: string;
  date: string;
  status: string;
  remarks: string;
  createdAt?: string;
}

export interface IStaffAttendanceRepository {
  findByTenantAndDate(
    tenantId: string,
    date: string
  ): Promise<(StaffAttendanceRecord & { id: string })[]>;
  saveBatch(
    tenantId: string,
    records: StaffAttendanceInput[],
    markedBy: string
  ): Promise<void>;
}
