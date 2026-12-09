// mappers/HealthPersistenceMapper.ts
// HealthRecord input/entity <-> Firestore document (Top 10 feature #4).
// Follows ParentPersistenceMapper: fromDTO / toFirestore / fromFirestore.
// Firestore rejects `undefined` values, so every optional field is omitted
// when absent; string arrays are trimmed, de-duplicated and capped.

import type { HealthRecordDocument } from "@/documents/HealthRecordDocument";
import type { HealthEntity } from "@/entities/health.entity";
import type { HealthRecordInput } from "@/types/health";

function cleanStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const s = String(v ?? "").trim();
    if (s && !seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase());
      out.push(s);
    }
  }
  return out.slice(0, 50);
}

function cleanVaccinations(values: unknown): { name: string; date?: string; dose?: string }[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v: any) => ({
      name: String(v?.name ?? "").trim(),
      ...(v?.date ? { date: String(v.date).slice(0, 10) } : {}),
      ...(v?.dose ? { dose: String(v.dose).trim().slice(0, 40) } : {}),
    }))
    .filter((v) => v.name)
    .slice(0, 50);
}

function cleanContacts(values: unknown): { name: string; relation?: string; phone: string }[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v: any) => ({
      name: String(v?.name ?? "").trim(),
      ...(v?.relation ? { relation: String(v.relation).trim().slice(0, 40) } : {}),
      phone: String(v?.phone ?? "").trim(),
    }))
    .filter((v) => v.name && v.phone)
    .slice(0, 5);
}

export class HealthPersistenceMapper {
  /** Raw input (API body / DTO) -> domain entity fields. */
  static fromDTO(input: HealthRecordInput, studentId: string, tenantId: string): Partial<HealthEntity> {
    return {
      healthId: studentId,
      studentId,
      tenantId,
      blood: { bloodGroup: input.bloodGroup?.trim() || undefined },
      conditions: {
        allergies: cleanStrings(input.allergies),
        chronicConditions: cleanStrings(input.chronicConditions),
      },
      immunisation: { vaccinations: cleanVaccinations(input.vaccinations) },
      emergency: { contacts: cleanContacts(input.emergencyContacts) },
      care: {
        medicalNotes: input.medicalNotes?.trim() || undefined,
        doctor: input.doctor
          ? {
              ...(input.doctor.name ? { name: input.doctor.name.trim() } : {}),
              ...(input.doctor.phone ? { phone: input.doctor.phone.trim() } : {}),
              ...(input.doctor.clinic ? { clinic: input.doctor.clinic.trim() } : {}),
            }
          : undefined,
      },
      metadata: { version: 1 },
    };
  }

  /** Domain entity -> Firestore document. */
  static toFirestore(entity: Partial<HealthEntity>, userId: string): HealthRecordDocument {
    const doc: HealthRecordDocument = {
      studentId: entity.studentId || "",
      tenantId: entity.tenantId || "",
      allergies: entity.conditions?.allergies ?? entity.allergies ?? [],
      chronicConditions: entity.conditions?.chronicConditions ?? entity.chronicConditions ?? [],
      vaccinations: entity.immunisation?.vaccinations ?? entity.vaccinations ?? [],
      emergencyContacts: entity.emergency?.contacts ?? entity.emergencyContacts ?? [],
      updatedBy: userId,
    };
    const bloodGroup = entity.blood?.bloodGroup ?? entity.bloodGroup;
    if (bloodGroup) doc.bloodGroup = bloodGroup;
    const notes = entity.care?.medicalNotes ?? entity.medicalNotes;
    if (notes) doc.medicalNotes = notes;
    const doctor = entity.care?.doctor ?? entity.doctor;
    if (doctor && (doctor.name || doctor.phone || doctor.clinic)) doc.doctor = doctor;
    return doc;
  }

  /** Firestore document -> domain entity. */
  static fromFirestore(doc: HealthRecordDocument): HealthEntity {
    return {
      healthId: doc.id || doc.studentId || "",
      id: doc.id || doc.studentId || "",
      studentId: doc.studentId || "",
      tenantId: doc.tenantId || "",
      blood: { bloodGroup: doc.bloodGroup },
      conditions: {
        allergies: Array.isArray(doc.allergies) ? doc.allergies : [],
        chronicConditions: Array.isArray(doc.chronicConditions) ? doc.chronicConditions : [],
      },
      immunisation: {
        vaccinations: Array.isArray(doc.vaccinations) ? doc.vaccinations : [],
      },
      emergency: {
        contacts: Array.isArray(doc.emergencyContacts) ? doc.emergencyContacts : [],
      },
      care: {
        medicalNotes: doc.medicalNotes,
        doctor: doc.doctor,
      },
      metadata: {
        version: 1,
        createdBy: (doc as any).createdBy,
        updatedBy: doc.updatedBy,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      },
      bloodGroup: doc.bloodGroup,
      allergies: Array.isArray(doc.allergies) ? doc.allergies : [],
      chronicConditions: Array.isArray(doc.chronicConditions) ? doc.chronicConditions : [],
      vaccinations: Array.isArray(doc.vaccinations) ? doc.vaccinations : [],
      emergencyContacts: Array.isArray(doc.emergencyContacts) ? doc.emergencyContacts : [],
      medicalNotes: doc.medicalNotes,
      doctor: doc.doctor,
      updatedBy: doc.updatedBy,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  /** Entity -> API-facing record shape. */
  static toRecord(entity: HealthEntity): import("@/types/health").HealthRecord {
    return {
      id: entity.healthId,
      studentId: entity.studentId,
      tenantId: entity.tenantId,
      bloodGroup: entity.blood.bloodGroup,
      allergies: entity.conditions.allergies,
      chronicConditions: entity.conditions.chronicConditions,
      vaccinations: entity.immunisation.vaccinations,
      emergencyContacts: entity.emergency.contacts,
      medicalNotes: entity.care.medicalNotes,
      doctor: entity.care.doctor,
      updatedBy: entity.metadata.updatedBy,
      createdAt:
        typeof entity.metadata.createdAt === "string"
          ? entity.metadata.createdAt
          : entity.metadata.createdAt?.toDate?.()?.toISOString?.(),
      updatedAt:
        typeof entity.metadata.updatedAt === "string"
          ? entity.metadata.updatedAt
          : entity.metadata.updatedAt?.toDate?.()?.toISOString?.(),
    };
  }
}
