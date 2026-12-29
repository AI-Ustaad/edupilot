// dto/CreateStudentDTO.ts
import { z } from "zod";

export const CreateStudentSchema = z.object({
  identity: z.object({
    admissionNumber: z.string().optional(),
    rollNumber: z.union([z.string(), z.number()]).optional(),
    cnicOrBForm: z.string().optional(),
  }),
  personal: z.object({
    firstName: z.string().min(1, "First name is required"),
    lastName: z.string().optional(),
    dateOfBirth: z.string().optional(),
    gender: z.enum(["Male", "Female", "Other"]).default("Male"),
    avatarUrl: z.string().optional(),
  }),
  academic: z.object({
    campusId: z.string(),
    classId: z.string(),
    sectionId: z.string().default("A"),
    admissionDate: z.string(),
  }),
  parentReferences: z.object({
    primaryParentId: z.string().nullable().optional(),
    emergencyContactPhone: z.string().optional(),
  }),
  contacts: z.object({
    phone: z.string().optional(),
    email: z.string().email().optional().or(z.literal("")),
    address: z.string().optional(),
  }).optional(),
  guardian: z.object({
    name: z.string().optional(),
    relation: z.string().optional(),
    phone: z.string().optional(),
  }).optional(),
  medical: z.object({
    bloodGroup: z.string().optional(),
    conditions: z.string().optional(),
  }).optional(),
  demographics: z.object({
    religion: z.string().optional(),
    nationality: z.string().optional(),
    previousSchool: z.string().optional(),
  }).optional(),
  status: z.string().default("Active"),
  admissionStatus: z.string().optional(),
  // Audit 29 Dec 2026 round 3: monthlyFee was missing from the schema,
  // so Zod stripped it on CREATE (explicit 0 included) and every read
  // fell back to the Rs 5,000 default. Explicit 0 = no fee, preserved.
  monthlyFee: z.number().nonnegative().optional(),
  metadata: z.object({
    version: z.number().default(1),
    source: z.string().optional(),
  }).optional(),
});

export type CreateStudentDTO = z.infer<typeof CreateStudentSchema>;
