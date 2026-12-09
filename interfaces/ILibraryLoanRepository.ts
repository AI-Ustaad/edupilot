// interfaces/ILibraryLoanRepository.ts
import type { LibraryLoan } from "@/types/library";

type NewLoan = Omit<LibraryLoan, "id" | "createdAt" | "updatedAt">;

export interface ILibraryLoanRepository {
  findById(id: string, tenantId: string): Promise<(LibraryLoan & { id: string }) | null>;
  listByTenant(tenantId: string): Promise<(LibraryLoan & { id: string })[]>;
  findByStudentIds(tenantId: string, studentIds: string[]): Promise<(LibraryLoan & { id: string })[]>;
  findActiveByBookId(bookId: string, tenantId: string): Promise<(LibraryLoan & { id: string })[]>;
  /** Transactional issue: decrements stock and creates the loan, or throws. */
  issueLoanAtomic(bookId: string, loan: NewLoan, tenantId: string): Promise<string>;
  /** Transactional return: marks returned and restores one copy, or throws. */
  returnLoanAtomic(loanId: string, tenantId: string): Promise<void>;
}
