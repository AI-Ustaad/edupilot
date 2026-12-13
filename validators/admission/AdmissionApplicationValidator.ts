// validators/admission/AdmissionApplicationValidator.ts
import { z } from "zod";
import {
  normalizePakistaniPhone,
  validateGuardianEmail,
  PAKISTANI_PHONE_MESSAGE,
} from "@/lib/validation/contact";
import { ADMISSION_STAGES } from "@/entities/admission-application.entity";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";

/**
 * Public admissions form (Top 10 feature #9). Minimal by design: only
 * what admissions needs to contact the family and place the child.
 * Guardian email is required — StudentService.create refuses enrolment
 * without a valid guardian email (feature #2 follow-up), so collecting
 * it here keeps an approved application enrolable without a second round
 * of contact.
 */
export const PublicApplicationSchema = z.object({
  studentFirstName: z
    .string()
    .trim()
    .min(2, "Student first name is required")
    .max(100, "Student first name is too long"),
  studentLastName: z.string().trim().max(100, "Student last name is too long").optional().default(""),
  dateOfBirth: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), {
      message: "Date of birth must be YYYY-MM-DD",
    }),
  gender: z.enum(["Male", "Female", "Other"]).optional().default("Male"),
  guardianName: z
    .string()
    .trim()
    .min(2, "Guardian name is required")
    .max(100, "Guardian name is too long"),
  guardianRelation: z.string().trim().max(50, "Relation is too long").optional().default("Guardian"),
  guardianPhone: z
    .string()
    .trim()
    .min(1, "Guardian phone is required")
    .refine((v) => normalizePakistaniPhone(v) !== null, {
      message: PAKISTANI_PHONE_MESSAGE,
    })
    .transform((v) => normalizePakistaniPhone(v) as string),
  guardianEmail: z
    .string()
    .trim()
    .min(1, "Guardian email is required")
    .refine((v) => !validateGuardianEmail(v).error, {
      message: "Guardian email must be a valid email address",
    })
    .transform((v) => validateGuardianEmail(v).value),
  classAppliedFor: z.string().trim().min(1, "Class applied for is required").max(50),
  previousSchool: z.string().trim().max(200, "Previous school is too long").optional().default(""),
  address: z.string().trim().max(500, "Address is too long").optional().default(""),
});

export type PublicApplicationFormInput = z.input<typeof PublicApplicationSchema>;
export type PublicApplicationValidated = z.output<typeof PublicApplicationSchema>;

export const StageMoveSchema = z.object({
  stage: z.enum(
    ADMISSION_STAGES as unknown as [
      AdmissionApplicationStage,
      ...AdmissionApplicationStage[],
    ],
    {
      errorMap: () => ({ message: "Stage is not a valid pipeline stage" }),
    }
  ),
});

export const ApplicationNoteSchema = z.object({
  note: z.string().trim().min(1, "Note must not be empty").max(2000, "Note is too long"),
});

/**
 * Admin inquiry (walk-in / phone / WhatsApp): staff record what the family
 * gave at the desk. Guardian email/phone are OPTIONAL here — a walk-in may
 * leave only a name + class — but when present they must be valid. The old
 * code reused the strict public schema, so an inquiry without an email
 * failed validation and the UI swallowed the error: silent no-op, list 0.
 * Enrolment still requires a guardian email (StudentService.create), which
 * staff collect before approving.
 */
export const InquirySchema = z.object({
  studentFirstName: z.string().trim().min(2, "Student first name is required").max(100),
  studentLastName: z.string().trim().max(100).optional().default(""),
  dateOfBirth: z.string().trim().optional().default("")
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Date of birth must be YYYY-MM-DD" }),
  gender: z.enum(["Male", "Female", "Other"]).optional().default("Male"),
  guardianName: z.string().trim().min(2, "Guardian name is required").max(100),
  guardianRelation: z.string().trim().max(50).optional().default("Guardian"),
  guardianPhone: z.string().trim().optional().default("")
    .refine((v) => v === "" || normalizePakistaniPhone(v) !== null, { message: PAKISTANI_PHONE_MESSAGE })
    .transform((v) => (v === "" ? "" : (normalizePakistaniPhone(v) as string))),
  guardianEmail: z.string().trim().optional().default("")
    .refine((v) => v === "" || !validateGuardianEmail(v).error, { message: "Guardian email must be a valid email address" })
    .transform((v) => (v === "" ? "" : validateGuardianEmail(v).value)),
  classAppliedFor: z.string().trim().min(1, "Class applied for is required").max(50),
  previousSchool: z.string().trim().max(200).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
});
