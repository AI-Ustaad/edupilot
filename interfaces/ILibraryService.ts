// interfaces/ILibraryService.ts
import type { Book } from "@/types/teacher";
import type { LibraryLoanWithStatus } from "@/types/library";
import type { CreateCatalogueBookInput, UpdateCatalogueBookInput, IssueBookInput } from "@/validators/library";

export interface ILibraryService {
  /** Stocked catalogue (Smart Book Center books, with inventory columns). */
  listCatalogue(tenantId: string, filters?: { category?: string }): Promise<(Book & { id: string })[]>;
  /** Add a book to the catalogue with physical stock (available = total). */
  addCatalogueBook(data: CreateCatalogueBookInput, tenantId: string, userId: string): Promise<Book>;
  /** Edit a catalogue entry; changing totalCopies shifts availability by the delta. */
  updateCatalogueBook(id: string, data: UpdateCatalogueBookInput, tenantId: string, userId: string): Promise<void>;
  /** Delete a catalogue entry; refused while copies are still out on loan. */
  deleteCatalogueBook(id: string, tenantId: string, userId: string): Promise<void>;
  /** Issue one copy to a student (atomic; throws when no copy is available). */
  issueBook(input: IssueBookInput, tenantId: string, userId: string): Promise<LibraryLoanWithStatus>;
  /** Return an issued loan (atomic; restores one copy). */
  returnBook(loanId: string, tenantId: string, userId: string): Promise<LibraryLoanWithStatus>;
  /** All loans, newest first, with overdue flags. */
  listLoans(tenantId: string, filters?: { status?: "issued" | "returned"; overdueOnly?: boolean; studentId?: string }): Promise<LibraryLoanWithStatus[]>;
  /** Issued loans past their due date, most overdue first. */
  listOverdue(tenantId: string): Promise<LibraryLoanWithStatus[]>;
  /** Loans for exactly these students — the parent-portal scoping entry point. */
  listLoansForStudents(studentIds: string[], tenantId: string): Promise<LibraryLoanWithStatus[]>;
}
