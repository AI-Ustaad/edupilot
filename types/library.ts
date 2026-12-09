// types/library.ts
// Library (feature #7): physical book lending built on the Smart Book
// Center's Book model (types/teacher.ts). The Book carries the catalogue
// fields (title/author/ISBN/category) plus stock (totalCopies /
// availableCopies); a LibraryLoan is one issue of one copy to one student.
// There is NO fines concept anywhere in the app (no late-fee / fineAmount
// on fees, invoices or ledger), so overdue is a status only — no fine field.

export type LibraryLoanStatus = "issued" | "returned";

export interface LibraryLoan {
  id: string;
  tenantId: string;
  /** Book id in the `books` collection (Smart Book Center model). */
  bookId: string;
  /** Denormalised at issue time so loan lists never need a book join. */
  bookTitle: string;
  studentId: string;
  /** Denormalised at issue time (StudentDocument.fullName). */
  studentName: string;
  /** ISO timestamp of the issue. */
  issuedAt: string;
  /** Due date as YYYY-MM-DD (date-only, compared in UTC). */
  dueDate: string;
  /** ISO timestamp of the return; absent while the book is out. */
  returnedAt?: string | null;
  status: LibraryLoanStatus;
  issuedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LibraryLoanWithStatus extends LibraryLoan {
  /** True when status is `issued` and the due date is before today (UTC). */
  isOverdue: boolean;
  /** Whole days past the due date; 0 when not overdue. */
  daysOverdue: number;
}

/** Date-only (YYYY-MM-DD) part of an ISO string, for UTC-safe comparison. */
export function toDateOnly(value: string | undefined | null): string {
  return (value || "").slice(0, 10);
}

/**
 * Overdue computation for a loan. Pure and timezone-safe: due dates are
 * date-only strings compared against today's UTC date, so the result does
 * not depend on the time of day the check runs.
 */
export function computeLoanStatus(
  loan: Pick<LibraryLoan, "status" | "dueDate">,
  now: Date = new Date()
): { isOverdue: boolean; daysOverdue: number } {
  if (loan.status !== "issued") return { isOverdue: false, daysOverdue: 0 };
  const due = toDateOnly(loan.dueDate);
  const today = now.toISOString().slice(0, 10);
  if (!due || due >= today) return { isOverdue: false, daysOverdue: 0 };
  const daysOverdue = Math.floor(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000
  );
  return { isOverdue: true, daysOverdue };
}

/** Attach the computed overdue status to a loan. */
export function withLoanStatus<T extends LibraryLoan>(
  loan: T,
  now: Date = new Date()
): T & { isOverdue: boolean; daysOverdue: number } {
  return { ...loan, ...computeLoanStatus(loan, now) };
}

export class LibraryError extends Error {
  constructor(
    public readonly code:
      | "BOOK_NOT_FOUND"
      | "STUDENT_NOT_FOUND"
      | "LOAN_NOT_FOUND"
      | "NO_COPIES_AVAILABLE"
      | "ALREADY_RETURNED"
      | "ACTIVE_LOANS_EXIST"
      | "INVALID_DUE_DATE",
    message: string
  ) {
    super(message);
    this.name = "LibraryError";
  }
}
