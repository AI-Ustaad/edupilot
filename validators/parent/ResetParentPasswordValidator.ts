// validators/parent/ResetParentPasswordValidator.ts
import { z } from "zod";

// Item 9 — admin parent password reset. The admin enters the new
// password (chosen UX: no generated temporary password is ever returned
// by the API, so no secret travels back over the wire or into logs).
// Minimum 6 characters, matching the parent create form /
// RegisterParentSchema and Firebase Auth's own minimum.
export const ResetParentPasswordSchema = z.object({
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(128, "Password must be at most 128 characters"),
});

export type ResetParentPasswordInput = z.infer<typeof ResetParentPasswordSchema>;
