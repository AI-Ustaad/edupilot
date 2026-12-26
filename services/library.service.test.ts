// Library (feature #7) — issue/return state machine, overdue computation,
// and parent scoping, at the service level with stubbed repositories.
// Atomicity of the stock decrement itself is covered by
// repositories/library-loan.repository.test.ts.
import { LibraryService } from "@/services/library.service";
import { LibraryError, computeLoanStatus } from "@/types/library";

const mockAuditLog = jest.fn();

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const mockPublish = (require("@/lib/events") as any).eventBus.publish as jest.Mock;

describe("LibraryService (feature #7: library catalogue + issue/return)", () => {
  const tenantId = "test-tenant";
  const userId = "admin-1";

  let mockBookService: any;
  let mockLoanRepo: any;
  let mockStudentRepo: any;
  let service: LibraryService;

  // In-memory stock backing the fake atomic issue/return, mirroring the
  // repository contract: refuse at 0 copies, restore on return.
  let stock: Record<string, { totalCopies: number; availableCopies: number }>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuditLog.mockResolvedValue(undefined);
    mockPublish.mockResolvedValue(undefined);

    stock = {
      "book-1": { totalCopies: 2, availableCopies: 2 },
      "book-empty": { totalCopies: 1, availableCopies: 0 },
    };

    mockBookService = {
      listBooks: jest.fn().mockResolvedValue([]),
      createBook: jest.fn().mockImplementation(async (data: any) => ({ id: "book-new", ...data })),
      getBookById: jest.fn().mockImplementation(async (id: string) => {
        if (id === "book-1") return { id, title: "Maths Textbook", totalCopies: 2, availableCopies: stock["book-1"].availableCopies };
        if (id === "book-empty") return { id, title: "Science Textbook", totalCopies: 1, availableCopies: 0 };
        return null;
      }),
      updateBook: jest.fn().mockResolvedValue(undefined),
      deleteBook: jest.fn().mockResolvedValue(undefined),
    };

    mockStudentRepo = {
      findById: jest.fn().mockImplementation(async (id: string) => {
        if (id === "student-1") return { id, fullName: "Ali Ahmed", tenantId };
        return null;
      }),
    };

    mockLoanRepo = {
      findById: jest.fn(),
      listByTenant: jest.fn().mockResolvedValue([]),
      findByStudentIds: jest.fn().mockResolvedValue([]),
      findActiveByBookId: jest.fn().mockResolvedValue([]),
      issueLoanAtomic: jest.fn().mockImplementation(async (bookId: string, loan: any) => {
        const s = stock[bookId];
        if (!s) throw new LibraryError("BOOK_NOT_FOUND", "Book not found");
        if (s.availableCopies <= 0) {
          throw new LibraryError("NO_COPIES_AVAILABLE", "No copies of this book are available to issue");
        }
        s.availableCopies -= 1;
        return "loan-1";
      }),
      returnLoanAtomic: jest.fn().mockImplementation(async () => {
        stock["book-1"].availableCopies = Math.min(
          stock["book-1"].availableCopies + 1,
          stock["book-1"].totalCopies
        );
      }),
    };

    service = new LibraryService(mockBookService, mockLoanRepo, mockStudentRepo);
  });

  describe("issueBook", () => {
    // Relative future date: a hard-coded due date silently turns this
    // suite red once the calendar passes it (isOverdue flips to true).
    const futureDueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    it("issues a copy and decrements availability", async () => {
      const loan = await service.issueBook(
        { bookId: "book-1", studentId: "student-1", dueDate: futureDueDate },
        tenantId,
        userId
      );
      expect(loan).toMatchObject({
        id: "loan-1",
        bookId: "book-1",
        bookTitle: "Maths Textbook",
        studentId: "student-1",
        studentName: "Ali Ahmed",
        status: "issued",
        dueDate: futureDueDate,
        isOverdue: false,
      });
      expect(stock["book-1"].availableCopies).toBe(1);
      expect(mockLoanRepo.issueLoanAtomic).toHaveBeenCalledWith(
        "book-1",
        expect.objectContaining({ bookId: "book-1", studentId: "student-1" }),
        tenantId
      );
      expect(mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "library.book.issued" }));
    });

    it("cannot issue when 0 copies are available", async () => {
      await expect(
        service.issueBook({ bookId: "book-empty", studentId: "student-1", dueDate: futureDueDate }, tenantId, userId)
      ).rejects.toMatchObject({ code: "NO_COPIES_AVAILABLE" });
      expect(stock["book-empty"].availableCopies).toBe(0);
      expect(mockAuditLog).not.toHaveBeenCalled();
    });

    it("cannot issue the last copy twice", async () => {
      stock["book-1"].availableCopies = 1;
      await service.issueBook({ bookId: "book-1", studentId: "student-1", dueDate: futureDueDate }, tenantId, userId);
      await expect(
        service.issueBook({ bookId: "book-1", studentId: "student-1", dueDate: futureDueDate }, tenantId, userId)
      ).rejects.toMatchObject({ code: "NO_COPIES_AVAILABLE" });
      expect(stock["book-1"].availableCopies).toBe(0);
    });

    it("refuses an unknown student without touching stock", async () => {
      await expect(
        service.issueBook({ bookId: "book-1", studentId: "student-404", dueDate: futureDueDate }, tenantId, userId)
      ).rejects.toMatchObject({ code: "STUDENT_NOT_FOUND" });
      expect(mockLoanRepo.issueLoanAtomic).not.toHaveBeenCalled();
      expect(stock["book-1"].availableCopies).toBe(2);
    });

    it("refuses an unknown book", async () => {
      await expect(
        service.issueBook({ bookId: "book-404", studentId: "student-1", dueDate: futureDueDate }, tenantId, userId)
      ).rejects.toMatchObject({ code: "BOOK_NOT_FOUND" });
      expect(mockLoanRepo.issueLoanAtomic).not.toHaveBeenCalled();
    });

    it("refuses a malformed due date", async () => {
      await expect(
        service.issueBook({ bookId: "book-1", studentId: "student-1", dueDate: "22 Dec 2026" }, tenantId, userId)
      ).rejects.toThrow();
      expect(mockLoanRepo.issueLoanAtomic).not.toHaveBeenCalled();
    });
  });

  describe("returnBook", () => {
    const issuedLoan = {
      id: "loan-1",
      tenantId,
      bookId: "book-1",
      bookTitle: "Maths Textbook",
      studentId: "student-1",
      studentName: "Ali Ahmed",
      issuedAt: "2026-12-08T00:00:00.000Z",
      dueDate: "2026-12-22",
      returnedAt: null,
      status: "issued" as const,
      issuedBy: userId,
    };

    it("returns the book and restores availability", async () => {
      stock["book-1"].availableCopies = 1;
      mockLoanRepo.findById.mockResolvedValue(issuedLoan);
      const returned = await service.returnBook("loan-1", tenantId, userId);
      expect(returned.status).toBe("returned");
      expect(returned.returnedAt).toBeTruthy();
      expect(stock["book-1"].availableCopies).toBe(2);
      expect(mockLoanRepo.returnLoanAtomic).toHaveBeenCalledWith("loan-1", tenantId);
      expect(mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "library.book.returned" }));
    });

    it("cannot return the same loan twice", async () => {
      mockLoanRepo.findById.mockResolvedValue({ ...issuedLoan, status: "returned", returnedAt: "2026-12-09T00:00:00.000Z" });
      await expect(service.returnBook("loan-1", tenantId, userId)).rejects.toMatchObject({
        code: "ALREADY_RETURNED",
      });
      expect(mockLoanRepo.returnLoanAtomic).not.toHaveBeenCalled();
    });

    it("refuses an unknown loan", async () => {
      mockLoanRepo.findById.mockResolvedValue(null);
      await expect(service.returnBook("loan-404", tenantId, userId)).rejects.toMatchObject({
        code: "LOAN_NOT_FOUND",
      });
      expect(mockLoanRepo.returnLoanAtomic).not.toHaveBeenCalled();
    });
  });

  describe("overdue computation", () => {
    it("flags a loan past its due date with whole days overdue", () => {
      expect(computeLoanStatus({ status: "issued", dueDate: "2026-12-01" }, new Date("2026-12-08T10:00:00Z"))).toEqual({
        isOverdue: true,
        daysOverdue: 7,
      });
    });

    it("does not flag a loan due today or in the future", () => {
      const now = new Date("2026-12-08T10:00:00Z");
      expect(computeLoanStatus({ status: "issued", dueDate: "2026-12-08" }, now)).toEqual({
        isOverdue: false,
        daysOverdue: 0,
      });
      expect(computeLoanStatus({ status: "issued", dueDate: "2026-12-22" }, now)).toEqual({
        isOverdue: false,
        daysOverdue: 0,
      });
    });

    it("never flags a returned loan, even past its due date", () => {
      expect(
        computeLoanStatus({ status: "returned", dueDate: "2026-12-01" }, new Date("2026-12-08T10:00:00Z"))
      ).toEqual({ isOverdue: false, daysOverdue: 0 });
    });

    it("listOverdue returns only overdue issued loans, most overdue first", async () => {
      mockLoanRepo.listByTenant.mockResolvedValue([
        { id: "l1", status: "issued", dueDate: "2026-01-01", bookId: "book-1", studentId: "student-1" },
        { id: "l2", status: "issued", dueDate: "2999-01-01", bookId: "book-1", studentId: "student-1" },
        { id: "l3", status: "returned", dueDate: "2026-01-01", bookId: "book-1", studentId: "student-1" },
      ]);
      const overdue = await service.listOverdue(tenantId);
      expect(overdue.map((l) => l.id)).toEqual(["l1"]);
      expect(overdue[0].isOverdue).toBe(true);
      expect(overdue[0].daysOverdue).toBeGreaterThan(0);
    });
  });

  describe("parent scoping", () => {
    it("queries only the given child ids", async () => {
      mockLoanRepo.findByStudentIds.mockResolvedValue([
        { id: "l1", status: "issued", dueDate: "2999-01-01", bookId: "book-1", studentId: "s-1", studentName: "Ali" },
      ]);
      const loans = await service.listLoansForStudents(["s-1"], tenantId);
      expect(mockLoanRepo.findByStudentIds).toHaveBeenCalledWith(tenantId, ["s-1"]);
      expect(loans).toHaveLength(1);
      expect(loans[0].studentId).toBe("s-1");
    });

    it("returns nothing without querying when the parent has no children", async () => {
      const loans = await service.listLoansForStudents([], tenantId);
      expect(loans).toEqual([]);
      expect(mockLoanRepo.findByStudentIds).not.toHaveBeenCalled();
    });
  });

  describe("catalogue", () => {
    it("adds a book fully available (available = total)", async () => {
      const book = await service.addCatalogueBook(
        { title: "Urdu Reader", author: "A. Khan", totalCopies: 3 },
        tenantId,
        userId
      );
      expect(mockBookService.createBook).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Urdu Reader", totalCopies: 3, availableCopies: 3 }),
        tenantId
      );
      expect(book.availableCopies).toBe(3);
    });

    it("refuses a catalogue book with zero copies", async () => {
      await expect(
        service.addCatalogueBook({ title: "Empty", totalCopies: 0 }, tenantId, userId)
      ).rejects.toThrow();
      expect(mockBookService.createBook).not.toHaveBeenCalled();
    });

    it("shifts availability by the stock delta when total copies change", async () => {
      mockBookService.getBookById.mockResolvedValue({
        id: "book-1",
        title: "Maths Textbook",
        totalCopies: 5,
        availableCopies: 3,
      });
      await service.updateCatalogueBook("book-1", { totalCopies: 8 }, tenantId, userId);
      expect(mockBookService.updateBook).toHaveBeenCalledWith(
        "book-1",
        expect.objectContaining({ totalCopies: 8, availableCopies: 6 }),
        tenantId,
        userId
      );

      mockBookService.getBookById.mockResolvedValue({
        id: "book-1",
        title: "Maths Textbook",
        totalCopies: 5,
        availableCopies: 3,
      });
      await service.updateCatalogueBook("book-1", { totalCopies: 3 }, tenantId, userId);
      expect(mockBookService.updateBook).toHaveBeenCalledWith(
        "book-1",
        expect.objectContaining({ totalCopies: 3, availableCopies: 1 }),
        tenantId,
        userId
      );
    });

    it("blocks deleting a book with copies still out on loan", async () => {
      mockLoanRepo.findActiveByBookId.mockResolvedValue([
        { id: "l1", status: "issued", bookId: "book-1" },
      ]);
      await expect(service.deleteCatalogueBook("book-1", tenantId, userId)).rejects.toMatchObject({
        code: "ACTIVE_LOANS_EXIST",
      });
      expect(mockBookService.deleteBook).not.toHaveBeenCalled();
    });

    it("deletes a book with no active loans", async () => {
      mockLoanRepo.findActiveByBookId.mockResolvedValue([]);
      await service.deleteCatalogueBook("book-1", tenantId, userId);
      expect(mockBookService.deleteBook).toHaveBeenCalledWith("book-1", tenantId, userId);
    });
  });
});
