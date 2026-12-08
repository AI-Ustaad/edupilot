// validators/health.ts
import { z } from "zod";
import { BLOOD_GROUPS } from "@/types/health";

const VaccinationSchema = z.object({
  name: z.string().trim().min(1, "Vaccination name is required").max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional(),
  dose: z.string().trim().max(40).optional(),
});

const EmergencyContactSchema = z.object({
  name: z.string().trim().min(1, "Contact name is required").max(100),
  relation: z.string().trim().max(40).optional(),
  phone: z.string().trim().min(1, "Contact phone is required").max(30),
});

const DoctorSchema = z.object({
  name: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  clinic: z.string().trim().max(100).optional(),
});

export const UpsertHealthSchema = z.object({
  bloodGroup: z
    .string()
    .trim()
    .refine((v) => !v || (BLOOD_GROUPS as string[]).includes(v.toUpperCase()), {
      message: "Blood group must be one of A+, A-, B+, B-, AB+, AB-, O+, O-",
    })
    .transform((v) => (v ? v.toUpperCase() : undefined))
    .optional(),
  allergies: z.array(z.string().trim().min(1).max(100)).max(50).optional().default([]),
  chronicConditions: z.array(z.string().trim().min(1).max(100)).max(50).optional().default([]),
  vaccinations: z.array(VaccinationSchema).max(50).optional().default([]),
  emergencyContacts: z.array(EmergencyContactSchema).max(5).optional().default([]),
  medicalNotes: z.string().trim().max(2000).optional(),
  doctor: DoctorSchema.optional(),
});

export type UpsertHealthInput = z.infer<typeof UpsertHealthSchema>;
