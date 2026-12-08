// Library (feature #7) — the atomic issue/return transaction.
// A fake Firestore transaction backed by an in-memory store drives the
// repository's real runTransaction callbacks, so the stock decrement /
// restore and the refusal paths are exercised for real, not just mocked.
import { LibraryLoanRepository } from "@/repositories/library-loan.repository";
import { LibraryError } from "@/types/library";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});

describe("LibraryLoanRepository — atomic issue/return", () => {
  const tenantId = "test-tenant";
  let repo: LibraryLoanRepository;
  let books: Map<string, any>;
  let loans: Map<string, any>;

  /** Fake transaction: reads/writes hit the in-memory stores by doc id. */
  function installFakeTransaction() {
    const { adminDb } = require("@/lib/firebase-admin");
    // NOTE: the firestore-mock factory's adminDb.collection().doc() always
    // returns ONE shared mockDocRef (id "mock-doc-id"), so a doc ref cannot
    // tell book-1 from book-empty. Replace collection() with refs that
    // carry the real id — the repository only needs .doc() here.
    adminDb.collection.mockImplementation((name: string) => ({
      doc: (id?: string) => ({ id: id ?? "mock-doc-id" }),
    }));
    const tx = {
      get: jest.fn(async (ref: any) => {
        const data = books.get(ref.id) ?? loans.get(ref.id);
        return { exists: data !== undefined, data: () => data };
      }),
      set: jest.fn(async (ref: any, data: any) => {
        loans.set(ref.id, { ...data });
      }),
      update: jest.fn(async (ref: any, patch: any) => {
        if (books.has(ref.id)) books.set(ref.id, { ...books.get(ref.id), ...patch });
        else if (loans.has(ref.id)) loans.set(ref.id, { ...loans.get(ref.id), ...patch });
      }),
      delete: jest.fn(async () => {}),
      create: jest.fn(async () => ({ id: "new-id" })),
    };
    adminDb.runTransaction.mockImplementation(async (fn: any) => fn(tx));
    return tx;
  }

  const loanData = (overrides: any = {}) => ({
    tenantId,
    bookId: "book-1",
    bookTitle: "Maths Textbook",
    studentId: "student-1",
    studentName: "Ali Ahmed",
    issuedAt: "2026-12-08T00:00:00.000Z",
    dueDate: "2026-12-22",
    returnedAt: null,
    status: "issued" as const,
    issuedBy: "admin-1",
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new LibraryLoanRepository();
    books = new Map([
      ["book-1", { title: "Maths Textbook", totalCopies: 2, availableCopies: 2 }],
      ["book-empty", { title: "Science Textbook", totalCopies: 1, availableCopies: 0 }],
      ["book-digital", { title: "E-book (no stock)" }],
    ]);
    loans = new Map();
    installFakeTransaction();
  });

  describe("issueLoanAtomic", () => {
    it("decrements availability and creates the loan", async () => {
      const id = await repo.issueLoanAtomic("book-1", loanData(), tenantId);
      expect(id).toBe("mock-doc-id");
      expect(books.get("book-1").availableCopies).toBe(1);
      const created = loans.get("mock-doc-id");
      expect(created).toMatchObject({
        bookId: "book-1",
        studentId: "student-1",
        status: "issued",
        dueDate: "2026-12-22",
        tenantId,
      });
    });

    it("refuses when 0 copies are available and creates no loan", async () => {
      await expect(repo.issueLoanAtomic("book-empty", loanData({ bookId: "book-empty" }), tenantId)).rejects.toMatchObject({
        code: "NO_COPIES_AVAILABLE",
      });
      expect(loans.size).toBe(0);
      expect(books.get("book-empty").availableCopies).toBe(0);
    });

    it("refuses a book with no stock fields at all (digital-only book)", async () => {
      await expect(
        repo.issueLoanAtomic("book-digital", loanData({ bookId: "book-digital" }), tenantId)
      ).rejects.toMatchObject({ code: "NO_COPIES_AVAILABLE" });
      expect(loans.size).toBe(0);
    });

    it("refuses an unknown book", async () => {
      await expect(repo.issueLoanAtomic("book-404", loanData({ bookId: "book-404" }), tenantId)).rejects.toMatchObject({
        code: "BOOK_NOT_FOUND",
      });
      expect(loans.size).toBe(0);
    });

    it("cannot lend the last copy twice in a row", async () => {
      books.set("book-1", { title: "Maths Textbook", totalCopies: 1, availableCopies: 1 });
      await repo.issueLoanAtomic("book-1", loanData(), tenantId);
      await expect(repo.issueLoanAtomic("book-1", loanData(), tenantId)).rejects.toMatchObject({
        code: "NO_COPIES_AVAILABLE",
      });
      expect(books.get("book-1").availableCopies).toBe(0);
    });
  });

  describe("returnLoanAtomic", () => {
    beforeEach(() => {
      loans.set("loan-1", loanData());
      books.set("book-1", { title: "Maths Textbook", totalCopies: 2, availableCopies: 1 });
    });

    it("marks the loan returned and restores one copy", async () => {
      await repo.returnLoanAtomic("loan-1", tenantId);
      expect(loans.get("loan-1").status).toBe("returned");
      expect(loans.get("loan-1").returnedAt).toBeTruthy();
      expect(books.get("book-1").availableCopies).toBe(2);
    });

    it("never restores availability above the stocked total", async () => {
      books.set("book-1", { title: "Maths Textbook", totalCopies: 2, availableCopies: 2 });
      await repo.returnLoanAtomic("loan-1", tenantId);
      expect(books.get("book-1").availableCopies).toBe(2);
    });

    it("refuses to return the same loan twice", async () => {
      await repo.returnLoanAtomic("loan-1", tenantId);
      await expect(repo.returnLoanAtomic("loan-1", tenantId)).rejects.toMatchObject({
        code: "ALREADY_RETURNED",
      });
      expect(books.get("book-1").availableCopies).toBe(2);
    });

    it("refuses an unknown loan", async () => {
      await expect(repo.returnLoanAtomic("loan-404", tenantId)).rejects.toMatchObject({
        code: "LOAN_NOT_FOUND",
      });
    });

    it("refuses a loan from another tenant", async () => {
      loans.set("loan-1", loanData({ tenantId: "other-tenant" }));
      await expect(repo.returnLoanAtomic("loan-1", tenantId)).rejects.toMatchObject({
        code: "LOAN_NOT_FOUND",
      });
      expect(books.get("book-1").availableCopies).toBe(1);
    });
  });

  describe("queries", () => {
    const seed = [
      { id: "l1", tenantId, bookId: "book-1", studentId: "s-1", status: "issued", issuedAt: "2026-12-08T00:00:00.000Z", dueDate: "2026-12-22" },
      { id: "l2", tenantId, bookId: "book-1", studentId: "s-2", status: "returned", issuedAt: "2026-12-01T00:00:00.000Z", dueDate: "2026-12-10" },
      { id: "l3", tenantId, bookId: "book-2", studentId: "s-1", status: "issued", issuedAt: "2026-12-05T00:00:00.000Z", dueDate: "2026-12-19" },
    ];

    beforeEach(() => {
      jest.spyOn(repo as any, "findAll").mockResolvedValue(seed);
    });

    it("listByTenant returns newest issued first", async () => {
      const list = await repo.listByTenant(tenantId);
      expect(list.map((l) => l.id)).toEqual(["l1", "l3", "l2"]);
    });

    it("findByStudentIds returns only those students' loans", async () => {
      const list = await repo.findByStudentIds(tenantId, ["s-1"]);
      expect(list.map((l) => l.id).sort()).toEqual(["l1", "l3"]);
      expect(await repo.findByStudentIds(tenantId, [])).toEqual([]);
    });

    it("findActiveByBookId returns only still-out loans for the book", async () => {
      const list = await repo.findActiveByBookId("book-1", tenantId);
      expect(list.map((l) => l.id)).toEqual(["l1"]);
    });
  });
});
