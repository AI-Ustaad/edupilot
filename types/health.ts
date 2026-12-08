// types/health.ts
// Student health / medical records (Top 10 feature #4).
//
// One health record per student, stored in the `student_health_records`
// Firestore collection with the document ID equal to the student ID, so a
// read is a single doc get and an upsert can never create a duplicate.
// Health data is sensitive: reads are always ownership-scoped in
// HealthService (admin full, teacher class-scoped, parent own-child only)
// and the API routes re-check that scope — never trust the client.

export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";

export const BLOOD_GROUPS: BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export interface VaccinationRecord {
  name: string;
  /** ISO date (YYYY-MM-DD) the dose was given. */
  date?: string;
  dose?: string;
}

export interface EmergencyContact {
  name: string;
  relation?: string;
  phone: string;
}

export interface DoctorInfo {
  name?: string;
  phone?: string;
  clinic?: string;
}

export interface HealthRecord {
  id: string;
  studentId: string;
  tenantId: string;
  bloodGroup?: BloodGroup | string;
  allergies: string[];
  chronicConditions: string[];
  vaccinations: VaccinationRecord[];
  emergencyContacts: EmergencyContact[];
  medicalNotes?: string;
  doctor?: DoctorInfo;
  /** True when no stored record exists and the values were seeded from the
   *  student's flat fields (bloodGroup / medicalConditions). */
  seededFromStudent?: boolean;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HealthRecordInput {
  bloodGroup?: string;
  allergies?: string[];
  chronicConditions?: string[];
  vaccinations?: VaccinationRecord[];
  emergencyContacts?: EmergencyContact[];
  medicalNotes?: string;
  doctor?: DoctorInfo;
}

/** One row of the admin health directory. */
export interface HealthDirectoryEntry {
  studentId: string;
  studentName: string;
  classGrade: string;
  section: string;
  rollNumber?: string | number;
  hasRecord: boolean;
  bloodGroup?: string;
  allergyCount: number;
  allergies: string[];
  chronicConditions: string[];
  emergencyContacts: EmergencyContact[];
  updatedAt?: string;
}

/** Essential health info a teacher sees for a student in their own class —
 *  deliberately a subset: no doctor details, no free-text medical notes. */
export interface TeacherHealthEntry {
  studentId: string;
  studentName: string;
  classGrade: string;
  section: string;
  rollNumber?: string | number;
  bloodGroup?: string;
  allergies: string[];
  chronicConditions: string[];
  emergencyContacts: EmergencyContact[];
}
