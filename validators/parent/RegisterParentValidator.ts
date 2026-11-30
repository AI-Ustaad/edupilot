// validators/parent/RegisterParentValidator.ts
import { z } from "zod";
import {
  normalizePakistaniPhone,
  isLegacyPakistaniPhone,
  isPlaceholderEmail,
  PAKISTANI_PHONE_MESSAGE,
  PLACEHOLDER_EMAIL_MESSAGE,
} from "@/lib/validation/contact";

// Parents page — shared B21 contact validation (see lib/validation/contact.ts).
// The create form is also the "Invite to Portal" flow: it is pre-filled from
// an existing guardian record, so a stored legacy 10-digit phone
// (e.g. 0303341057) re-submitted unchanged must NOT be rejected here — the
// route cannot tell "unchanged" from "newly typed", so the legacy shape is
// grandfathered server-side while the client enforces the strict create
// rule for freshly typed values (resolvePhoneForCreate) and the edit rule
// (resolvePhoneForEdit) for pre-filled ones. Anything that is neither a
// valid 11-digit number nor the legacy 10-digit shape is rejected, and a
// valid number is stored in canonical 03XXXXXXXXX form.
const parentPhoneSchema = z
  .string()
  .optional()
  .default("")
  .transform((raw) => (raw ?? "").trim())
  .refine(
    (value) =>
      value === "" ||
      normalizePakistaniPhone(value) !== null ||
      isLegacyPakistaniPhone(value),
    { message: PAKISTANI_PHONE_MESSAGE },
  )
  .transform((value) => normalizePakistaniPhone(value) ?? value);

export const RegisterParentSchema = z.object({
  email: z
    .string()
    .email("Valid email is required")
    .refine((email) => !isPlaceholderEmail(email), {
      message: PLACEHOLDER_EMAIL_MESSAGE,
    }),
  password: z.string().min(6, "Password must be at least 6 characters"),
  fullName: z.string().min(1, "Full name is required"),
  phone: parentPhoneSchema,
  studentIds: z.array(z.string()).min(1, "At least one student ID is required"),
});

export type RegisterParentInput = z.infer<typeof RegisterParentSchema>;
