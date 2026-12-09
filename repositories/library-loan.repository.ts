// repositories/library-loan.repository.ts
// Library (feature #7): one Firestore collection (`library_loans`) holds
// every issue/return. Issue and return run inside a Firestore transaction
// against the `books` doc so two simultaneous issues can never lend the
// same last copy, and a return can never push availability above the
// stocked total.
import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import { BaseRepository } from "./base.repository";
import { LibraryError, type LibraryLoan } from "@/types/library";
import type { ILibraryLoanRepository } from "@/interfaces/ILibraryLoanRepository";

type NewLoan = Omit<LibraryLoan, "id" | "createdAt" | "updatedAt">;

export class LibraryLoanRepository
  extends BaseRepository<LibraryLoan>
  implements ILibraryLoanRepository
{
  constructor() {
    super("library_loans");
  }

  /** All loans for the tenant, newest issued first. */
  async listByTenant(tenantId: string): Promise<(LibraryLoan & { id: string })[]> {
    const all = await this.findAll(tenantId);
    return all.sort((a, b) => String(b.issuedAt || "").localeCompare(String(a.issuedAt || "")));
  }

  /** Loans for any of the given students (in-memory filter: no composite index needed). */
  async findByStudentIds(
    tenantId: string,
    studentIds: string[]
  ): Promise<(LibraryLoan & { id: string })[]> {
    if (studentIds.length === 0) return [];
    const wanted = new Set(studentIds);
    const all = await this.listByTenant(tenantId);
    return all.filter((l) => wanted.has(l.studentId));
  }

  /** Still-out loans for one book (used to block deleting a stocked book). */
  async findActiveByBookId(
    bookId: string,
    tenantId: string
  ): Promise<(LibraryLoan & { id: string })[]> {
    const all = await this.listByTenant(tenantId);
    return all.filter((l) => l.bookId === bookId && l.status === "issued");
  }

  /**
   * Atomically lend one copy: read the book inside the transaction, refuse
   * when it has no lendable stock, decrement availableCopies, and create
   * the loan. Throws LibraryError NO_COPIES_AVAILABLE / BOOK_NOT_FOUND.
   */
  async issueLoanAtomic(bookId: string, loan: NewLoan, tenantId: string): Promise<string> {
    const bookRef = this.db.collection("books").doc(bookId);
    const loansCol = this.db.collection(this.collectionName);
    const loanRef = loansCol.doc();

    await adminDb.runTransaction(async (tx) => {
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists) {
        throw new LibraryError("BOOK_NOT_FOUND", "Book not found");
      }
      const book = bookSnap.data() as { totalCopies?: number; availableCopies?: number } | undefined;
      const available = book?.availableCopies ?? 0;
      if (available <= 0) {
        throw new LibraryError(
          "NO_COPIES_AVAILABLE",
          "No copies of this book are available to issue"
        );
      }
      tx.update(bookRef, { availableCopies: available - 1, updatedAt: dbTimestamp });
      tx.set(loanRef, {
        ...loan,
        tenantId,
        schoolId: tenantId,
        createdAt: dbTimestamp,
        updatedAt: dbTimestamp,
      });
    });

    return loanRef.id;
  }

  /**
   * Atomically return a loan: refuse when it is not currently issued,
   * mark it returned, and restore one copy (clamped at the stocked total,
   * in case the total was lowered while the copy was out).
   * Throws LibraryError LOAN_NOT_FOUND / ALREADY_RETURNED.
   */
  async returnLoanAtomic(loanId: string, tenantId: string): Promise<void> {
    const loanRef = this.db.collection(this.collectionName).doc(loanId);

    await adminDb.runTransaction(async (tx) => {
      const loanSnap = await tx.get(loanRef);
      if (!loanSnap.exists) {
        throw new LibraryError("LOAN_NOT_FOUND", "Loan not found");
      }
      const loan = loanSnap.data() as LibraryLoan | undefined;
      if (!loan || loan.status !== "issued") {
        throw new LibraryError("ALREADY_RETURNED", "This book has already been returned");
      }
      if (loan.tenantId && loan.tenantId !== tenantId) {
        throw new LibraryError("LOAN_NOT_FOUND", "Loan not found");
      }

      const bookRef = this.db.collection("books").doc(loan.bookId);
      const bookSnap = await tx.get(bookRef);
      const book = bookSnap.data() as { totalCopies?: number; availableCopies?: number } | undefined;
      const total = book?.totalCopies ?? 0;
      const available = book?.availableCopies ?? 0;
      const restored = total > 0 ? Math.min(available + 1, total) : available + 1;

      tx.update(loanRef, {
        status: "returned",
        returnedAt: new Date().toISOString(),
        updatedAt: dbTimestamp,
      });
      if (bookSnap.exists) {
        tx.update(bookRef, { availableCopies: restored, updatedAt: dbTimestamp });
      }
    });
  }
}
