// documents/HealthRecordDocument.ts
// Firestore document for one student's health record (Top 10 feature #4).
// Collection: `student_health_records`, document ID = studentId (one record
// per student; upsert via setWithId, never add()).
//
// Query discipline (same as alert_deliveries): single-field equality
// queries only — no composite where() — and in-memory sort, so no new
// Firestore composite index is needed.

export interface HealthRecordDocument {
  id?: string;
  studentId: string;
  tenantId: string;
  bloodGroup?: string;
  allergies?: string[];
  chronicConditions?: string[];
  vaccinations?: { name: string; date?: string; dose?: string }[];
  emergencyContacts?: { name: string; relation?: string; phone: string }[];
  medicalNotes?: string;
  doctor?: { name?: string; phone?: string; clinic?: string };
  updatedBy?: string;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}
