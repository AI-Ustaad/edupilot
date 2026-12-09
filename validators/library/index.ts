// validators/library/index.ts
// Library (feature #7): book catalogue + issue/return validation.
import { z } from "zod";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A stocked catalogue entry: a Book plus a mandatory physical stock count. */
export const CreateCatalogueBookSchema = z.object({
  title: z.string().min(1, "Title is required"),
  author: z.string().optional(),
  subject: z.string().optional(),
  classGrade: z.string().optional(),
  isbn: z.string().optional(),
  publisher: z.string().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  totalCopies: z.number().int().min(1, "Total copies must be at least 1"),
});
export type CreateCatalogueBookInput = z.infer<typeof CreateCatalogueBookSchema>;

/** Partial catalogue update (stock counts included; availableCopies is an
 * admin correction — the issue/return flow is the normal way it moves). */
export const UpdateCatalogueBookSchema = CreateCatalogueBookSchema.partial().extend({
  availableCopies: z.number().int().min(0, "Available copies cannot be negative").optional(),
});
export type UpdateCatalogueBookInput = z.infer<typeof UpdateCatalogueBookSchema>;

/** Issue one copy to a student. Due date is a YYYY-MM-DD calendar date. */
export const IssueBookSchema = z.object({
  bookId: z.string().min(1, "Book is required"),
  studentId: z.string().min(1, "Student is required"),
  dueDate: z
    .string()
    .regex(DATE_ONLY, "Due date must be YYYY-MM-DD")
    .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Due date must be a valid date"),
});
export type IssueBookInput = z.infer<typeof IssueBookSchema>;

/** Return a loan by its id. */
export const ReturnBookSchema = z.object({
  loanId: z.string().min(1, "Loan is required"),
});
export type ReturnBookInput = z.infer<typeof ReturnBookSchema>;
