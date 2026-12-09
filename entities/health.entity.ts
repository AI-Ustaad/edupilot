// entities/health.entity.ts
// Domain entity for a student's health record (Top 10 feature #4).
// Mirrors the StudentEntity shape: nested domain blocks, flat legacy
// compat fields only where the Firestore document already carries them.

import type { BloodGroup, DoctorInfo, EmergencyContact, VaccinationRecord } from "@/types/health";

export interface HealthEntity {
  healthId: string;
  studentId: string;
  tenantId: string;

  blood: {
    bloodGroup?: BloodGroup | string;
  };
  conditions: {
    allergies: string[];
    chronicConditions: string[];
  };
  immunisation: {
    vaccinations: VaccinationRecord[];
  };
  emergency: {
    contacts: EmergencyContact[];
  };
  care: {
    medicalNotes?: string;
    doctor?: DoctorInfo;
  };

  metadata: {
    version: number;
    createdBy?: string;
    updatedBy?: string;
    createdAt?: any;
    updatedAt?: any;
  };

  // Legacy compat (flat Firestore fields)
  id?: string;
  bloodGroup?: string;
  allergies?: string[];
  chronicConditions?: string[];
  vaccinations?: VaccinationRecord[];
  emergencyContacts?: EmergencyContact[];
  medicalNotes?: string;
  doctor?: DoctorInfo;
  updatedBy?: string;
  createdAt?: any;
  updatedAt?: any;
}
