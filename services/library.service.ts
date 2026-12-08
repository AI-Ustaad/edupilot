// services/library.service.ts
// Library (feature #7): physical book catalogue + issue/return on top of
// the Smart Book Center's Book model.
//
// Catalogue entries ARE Books (types/teacher.ts) — the library only adds
// stock fields (category / totalCopies / availableCopies) to that model,
// so the teacher-facing Book Center keeps working untouched. Lending is a
// separate `library_loans` collection; issue/return run as Firestore
// transactions in LibraryLoanRepository so stock can never go negative
// and a return can never over-restore.
//
// No fines: the app has no fines concept (no late-fee / fineAmount on
// fees, invoices or ledger), so overdue is a computed status only.
import { BookService } from "./book.service";
import { LibraryLoanRepository } from "@/repositories/library-loan.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import {
  CreateCatalogueBookSchema,
  UpdateCatalogueBookSchema,
  IssueBookSchema,
  type CreateCatalogueBookInput,
  type UpdateCatalogueBookInput,
  type IssueBookInput,
} from "@/validators/library";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import {
  LibraryError,
  withLoanStatus,
  type LibraryLoan,
  type LibraryLoanWithStatus,
} from "@/types/library";
import type { Book } from "@/types/teacher";
import type { ILibraryService } from "@/interfaces/ILibraryService";
import type { ILibraryLoanRepository } from "@/interfaces/ILibraryLoanRepository";
import type { IBookService } from "@/interfaces/IBookService";
import type { IStudentRepository } from "@/interfaces/IStudentRepository";

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

function studentDisplayName(student: any): string {
  const full = String(student?.fullName || "").trim();
  if (full) return full;
  const parts = [student?.firstName, student?.lastName].filter(Boolean).join(" ").trim();
  if (parts) return parts;
  return String(student?.admissionNumber || student?.id || "Student");
}

export class LibraryService implements ILibraryService {
  private audit: AuditService;
  private validation: ValidationService;

  constructor(
    private bookService: IBookService = new BookService(),
    private loanRepo: ILibraryLoanRepository = new LibraryLoanRepository(),
    private studentRepo: IStudentRepository = new StudentRepository() as unknown as IStudentRepository
  ) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
  }

  // ─── Catalogue ──────────────────────────────────────────────

  async listCatalogue(
    tenantId: string,
    filters?: { category?: string }
  ): Promise<(Book & { id: string })[]> {
    const books = await this.bookService.listBooks(tenantId);
    const list = filters?.category
      ? books.filter((b) => (b.category || "") === filters.category)
      : books;
    return [...list].sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  }

  async addCatalogueBook(
    data: CreateCatalogueBookInput,
    tenantId: string,
    userId: string
  ): Promise<Book> {
    const parsed = this.validation.validateOrThrow(CreateCatalogueBookSchema, data);
    // A new stocked book starts fully available.
    const book = await this.bookService.createBook(
      { ...parsed, availableCopies: parsed.totalCopies },
      tenantId
    );
    await invalidateCache(`books:${tenantId}`);

    await this.audit.log({
      action: "library.book.created",
      userId,
      tenantId,
      entityId: (book as Book).id,
      entityType: "book",
      metadata: { title: parsed.title, totalCopies: parsed.totalCopies },
    });
    await eventBus.publish(
      EVENTS.LIBRARY_BOOK_CREATED,
      { tenantId, bookId: (book as Book).id, title: parsed.title, totalCopies: parsed.totalCopies },
      tenantId
    );
    return book;
  }

  async updateCatalogueBook(
    id: string,
    data: UpdateCatalogueBookInput,
    tenantId: string,
    userId: string
  ): Promise<void> {
    const parsed = this.validation.validateOrThrow(UpdateCatalogueBookSchema, data);
    const existing = await this.bookService.getBookById(id, tenantId);
    if (!existing) throw new LibraryError("BOOK_NOT_FOUND", "Book not found");

    const updates: Record<string, unknown> = { ...parsed };
    if (parsed.totalCopies !== undefined) {
      // Shift availability by the stock delta (clamped to the new total),
      // unless the admin explicitly set availableCopies as a correction.
      if (parsed.availableCopies === undefined) {
        const oldTotal = existing.totalCopies ?? parsed.totalCopies;
        const oldAvailable = existing.availableCopies ?? oldTotal;
        updates.availableCopies = clamp(
          oldAvailable + (parsed.totalCopies - oldTotal),
          0,
          parsed.totalCopies
        );
      } else {
        updates.availableCopies = clamp(parsed.availableCopies, 0, parsed.totalCopies);
      }
    } else if (parsed.availableCopies !== undefined) {
      const total = existing.totalCopies ?? parsed.availableCopies;
      updates.availableCopies = clamp(parsed.availableCopies, 0, total);
    }

    await this.bookService.updateBook(id, updates, tenantId, userId);
    await invalidateCache(`books:${tenantId}`);

    await this.audit.log({
      action: "library.book.updated",
      userId,
      tenantId,
      entityId: id,
      entityType: "book",
      metadata: { updates },
    });
  }

  async deleteCatalogueBook(id: string, tenantId: string, userId: string): Promise<void> {
    const active = await this.loanRepo.findActiveByBookId(id, tenantId);
    if (active.length > 0) {
      throw new LibraryError(
        "ACTIVE_LOANS_EXIST",
        `Cannot delete this book: ${active.length} ${active.length === 1 ? "copy is" : "copies are"} still out on loan`
      );
    }
    await this.bookService.deleteBook(id, tenantId, userId);
    await invalidateCache(`books:${tenantId}`);
  }

  // ─── Issue / return ─────────────────────────────────────────

  async issueBook(
    input: IssueBookInput,
    tenantId: string,
    userId: string
  ): Promise<LibraryLoanWithStatus> {
    const parsed = this.validation.validateOrThrow(IssueBookSchema, input);

    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) throw new LibraryError("STUDENT_NOT_FOUND", "Student not found");

    const book = await this.bookService.getBookById(parsed.bookId, tenantId);
    if (!book) throw new LibraryError("BOOK_NOT_FOUND", "Book not found");

    // Atomic: the repository refuses (NO_COPIES_AVAILABLE) when the last
    // copy is already out, so stock can never go negative.
    const loanData: Omit<LibraryLoan, "id" | "createdAt" | "updatedAt"> = {
      tenantId,
      bookId: parsed.bookId,
      bookTitle: book.title,
      studentId: parsed.studentId,
      studentName: studentDisplayName(student),
      issuedAt: new Date().toISOString(),
      dueDate: parsed.dueDate,
      returnedAt: null,
      status: "issued",
      issuedBy: userId,
    };
    const loanId = await this.loanRepo.issueLoanAtomic(parsed.bookId, loanData, tenantId);

    await this.audit.log({
      action: "library.book.issued",
      userId,
      tenantId,
      entityId: loanId,
      entityType: "library_loan",
      metadata: { bookId: parsed.bookId, bookTitle: book.title, studentId: parsed.studentId, dueDate: parsed.dueDate },
    });
    await eventBus.publish(
      EVENTS.LIBRARY_BOOK_ISSUED,
      { tenantId, loanId, bookId: parsed.bookId, studentId: parsed.studentId, dueDate: parsed.dueDate },
      tenantId
    );

    return withLoanStatus({ ...loanData, id: loanId });
  }

  async returnBook(
    loanId: string,
    tenantId: string,
    userId: string
  ): Promise<LibraryLoanWithStatus> {
    const loan = await this.loanRepo.findById(loanId, tenantId);
    if (!loan) throw new LibraryError("LOAN_NOT_FOUND", "Loan not found");
    if (loan.status !== "issued") {
      throw new LibraryError("ALREADY_RETURNED", "This book has already been returned");
    }

    // Atomic: re-checks inside the transaction and restores one copy.
    await this.loanRepo.returnLoanAtomic(loanId, tenantId);

    await this.audit.log({
      action: "library.book.returned",
      userId,
      tenantId,
      entityId: loanId,
      entityType: "library_loan",
      metadata: { bookId: loan.bookId, studentId: loan.studentId },
    });
    await eventBus.publish(
      EVENTS.LIBRARY_BOOK_RETURNED,
      { tenantId, loanId, bookId: loan.bookId, studentId: loan.studentId },
      tenantId
    );

    return withLoanStatus({
      ...loan,
      status: "returned",
      returnedAt: new Date().toISOString(),
    });
  }

  // ─── Reads ──────────────────────────────────────────────────

  async listLoans(
    tenantId: string,
    filters?: { status?: "issued" | "returned"; overdueOnly?: boolean; studentId?: string }
  ): Promise<LibraryLoanWithStatus[]> {
    let loans = await this.loanRepo.listByTenant(tenantId);
    if (filters?.studentId) loans = loans.filter((l) => l.studentId === filters.studentId);
    if (filters?.status) loans = loans.filter((l) => l.status === filters.status);
    const withStatus = loans.map((l) => withLoanStatus(l));
    if (filters?.overdueOnly) return withStatus.filter((l) => l.isOverdue);
    return withStatus;
  }

  async listOverdue(tenantId: string): Promise<LibraryLoanWithStatus[]> {
    const loans = await this.listLoans(tenantId, { status: "issued", overdueOnly: true });
    return loans.sort((a, b) => b.daysOverdue - a.daysOverdue);
  }

  async listLoansForStudents(
    studentIds: string[],
    tenantId: string
  ): Promise<LibraryLoanWithStatus[]> {
    // Parent scoping lives here: only the student ids the caller passes in
    // (the parent's own children, resolved by ParentsService.getChildIds)
    // are ever queried. Nothing else is visible through this method.
    if (studentIds.length === 0) return [];
    const loans = await this.loanRepo.findByStudentIds(tenantId, studentIds);
    return loans.map((l) => withLoanStatus(l));
  }
}
