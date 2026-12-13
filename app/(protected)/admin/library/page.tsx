"use client";
import React, { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus, Pencil, Trash2, Loader2, AlertCircle, Undo2, AlertTriangle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { TableSkeleton } from "@/components/Skeletons";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { extractErrorMessage } from "@/lib/api/errorMessage";

// Library (feature #7): physical book catalogue + issue/return, admin side.
// Catalogue entries are Smart Book Center books with stock (total /
// available copies). Issuing decrements availability atomically; returning
// restores one copy. Overdue is a status only — the app has no fines.
function defaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
}

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

const inputCls = "border rounded px-3 py-2 text-sm w-full";
const btnPrimary = "bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold disabled:opacity-50 flex items-center gap-2";

export default function LibraryPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [formError, setFormError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [isbn, setIsbn] = useState("");
  const [category, setCategory] = useState("");
  const [totalCopies, setTotalCopies] = useState("1");

  const [issueBookId, setIssueBookId] = useState("");
  const [issueStudentId, setIssueStudentId] = useState("");
  const [issueDueDate, setIssueDueDate] = useState(defaultDueDate());
  const [issueError, setIssueError] = useState("");
  const [bookToDelete, setBookToDelete] = useState<any | null>(null);

  // Canonical source: GET /library/books returns an ARRAY (same `books`
  // collection Teacher Manage Books reads). safeObject() on an array
  // returns {} — that made the catalogue + issue dropdown always empty
  // while Add Book toasted success. Parse with safeArray directly.
  const { data: books = [], isLoading: catalogueLoading } = useQuery<any[]>({
    queryKey: ["library-catalogue", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/library/books")),
  });

  const { data: loans = [], isLoading: loansLoading } = useQuery<any[]>({
    queryKey: ["library-loans", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/library/loans")),
  });

  const { data: students = [] } = useQuery<any[]>({
    queryKey: ["library-students", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/students?limit=9999")),
  });

  const stockedBooks = useMemo(() => books.filter((b: any) => Number(b.totalCopies) > 0), [books]);
  const overdueLoans = useMemo(() => loans.filter((l: any) => l.isOverdue), [loans]);
  const issuedLoans = useMemo(() => loans.filter((l: any) => l.status === "issued"), [loans]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["library-catalogue", tenantId] });
    await queryClient.invalidateQueries({ queryKey: ["library-loans", tenantId] });
    await queryClient.invalidateQueries({ queryKey: ["books", tenantId] });
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setAuthor("");
    setIsbn("");
    setCategory("");
    setTotalCopies("1");
    setFormError("");
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        author: author.trim() || undefined,
        isbn: isbn.trim() || undefined,
        category: category.trim() || undefined,
        totalCopies: Number(totalCopies),
      };
      if (editingId) return apiClient.put(`/library/books/${editingId}`, payload);
      return apiClient.post("/library/books", payload);
    },
    onSuccess: async () => {
      showToast(editingId ? "Catalogue entry updated." : "Book added to the catalogue.", "success");
      resetForm();
      await refresh();
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message || "Failed to save the book.";
      setFormError(message);
      showToast(message, "error");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/library/books/${id}`),
    onSuccess: async () => {
      showToast("Book removed from the catalogue.", "success");
      setBookToDelete(null);
      await refresh();
    },
    onError: (err: any) => {
      // e.g. ACTIVE_LOANS_EXIST: "Cannot delete this book: N copies are
      // still out on loan" — surface it, keep modal open.
      showToast(extractErrorMessage(err, "Failed to delete the book."), "error");
    },
  });

  const issueMutation = useMutation({
    mutationFn: async () =>
      apiClient.post("/library/loans", { bookId: issueBookId, studentId: issueStudentId, dueDate: issueDueDate }),
    onSuccess: async () => {
      showToast("Book issued.", "success");
      setIssueError("");
      setIssueBookId("");
      setIssueStudentId("");
      setIssueDueDate(defaultDueDate());
      await refresh();
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message || "Failed to issue the book.";
      setIssueError(message);
      showToast(message, "error");
    },
  });

  const returnMutation = useMutation({
    mutationFn: async (loanId: string) => apiClient.post(`/library/loans/${loanId}/return`, {}),
    onSuccess: async () => {
      showToast("Book returned.", "success");
      await refresh();
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message || "Failed to return the book.";
      showToast(message, "error");
    },
  });

  const startEdit = (b: any) => {
    setEditingId(b.id);
    setTitle(b.title || "");
    setAuthor(b.author || "");
    setIsbn(b.isbn || "");
    setCategory(b.category || "");
    setTotalCopies(String(b.totalCopies ?? 1));
    setFormError("");
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.library.view]}>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BookOpen size={24} /> Library
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Physical book catalogue and lending. Catalogue entries are the same books as the Smart Book
            Center, with stock counts added. Overdue books are flagged — the school has no fines.
          </p>
        </div>

        {overdueLoans.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start gap-2">
            <AlertTriangle size={18} className="text-amber-600 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-800 text-sm">
                {overdueLoans.length} {overdueLoans.length === 1 ? "book is" : "books are"} overdue
              </p>
              <p className="text-sm text-amber-700">
                {overdueLoans.map((l: any) => `${l.bookTitle} — ${l.studentName} (${l.daysOverdue}d)`).join("; ")}
              </p>
            </div>
          </div>
        )}

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">{editingId ? "Edit catalogue entry" : "Add a book to the catalogue"}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title *" className={inputCls} />
            <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author" className={inputCls} />
            <input value={isbn} onChange={(e) => setIsbn(e.target.value)} placeholder="ISBN" className={inputCls} />
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className={inputCls} />
            <input
              type="number"
              min={1}
              value={totalCopies}
              onChange={(e) => setTotalCopies(e.target.value)}
              placeholder="Total copies"
              className={inputCls}
            />
          </div>
          <p className="text-xs text-gray-500">
            Editing total copies shifts availability by the same amount (copies out on loan stay out).
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || !title.trim() || Number(totalCopies) < 1}
              className={btnPrimary}
            >
              {saveMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : editingId ? <Pencil size={15} /> : <Plus size={15} />}
              {editingId ? "Save changes" : "Add book"}
            </button>
            {editingId && (
              <button onClick={resetForm} className="px-4 py-2 rounded text-sm border font-semibold">
                Cancel
              </button>
            )}
          </div>
          {formError && (
            <p className="text-sm text-red-700 flex items-center gap-1">
              <AlertCircle size={14} /> {formError}
            </p>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3">Catalogue</h2>
          {catalogueLoading ? (
            <TableSkeleton />
          ) : books.length === 0 ? (
            <p className="text-sm text-gray-600">No books in the catalogue yet. Add one above.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Title</th>
                    <th className="py-2 pr-2">Author</th>
                    <th className="py-2 pr-2">ISBN</th>
                    <th className="py-2 pr-2">Category</th>
                    <th className="py-2 pr-2">Total</th>
                    <th className="py-2 pr-2">Available</th>
                    <th className="py-2 pr-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {books.map((b: any) => (
                    <tr key={b.id} className="border-b last:border-0">
                      <td className="py-2 pr-2 font-medium">{b.title}</td>
                      <td className="py-2 pr-2">{b.author || "—"}</td>
                      <td className="py-2 pr-2">{b.isbn || "—"}</td>
                      <td className="py-2 pr-2">{b.category || "—"}</td>
                      <td className="py-2 pr-2">{b.totalCopies ?? "—"}</td>
                      <td className="py-2 pr-2">
                        {b.totalCopies == null ? (
                          <span className="text-gray-400">Not stocked</span>
                        ) : Number(b.availableCopies) === 0 ? (
                          <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded text-xs font-semibold">None available</span>
                        ) : (
                          b.availableCopies
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex gap-1">
                          <button onClick={() => startEdit(b)} title="Edit" className="p-1.5 rounded border hover:bg-gray-50">
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => setBookToDelete(b)}
                            disabled={deleteMutation.isPending}
                            title="Delete"
                            className="p-1.5 rounded border hover:bg-red-50 text-red-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">Issue a book</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select value={issueBookId} onChange={(e) => setIssueBookId(e.target.value)} className={inputCls}>
              <option value="">Select a book…</option>
              {stockedBooks.map((b: any) => (
                <option key={b.id} value={b.id} disabled={Number(b.availableCopies) === 0}>
                  {b.title} ({b.availableCopies}/{b.totalCopies} available)
                </option>
              ))}
            </select>
            <select value={issueStudentId} onChange={(e) => setIssueStudentId(e.target.value)} className={inputCls}>
              <option value="">Select a student…</option>
              {students.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.fullName || s.firstName || "Student"}{s.classGrade ? ` — ${s.classGrade}` : ""}{s.rollNumber ? ` (Roll ${s.rollNumber})` : ""}
                </option>
              ))}
            </select>
            <input type="date" value={issueDueDate} onChange={(e) => setIssueDueDate(e.target.value)} className={inputCls} />
          </div>
          <button
            onClick={() => issueMutation.mutate()}
            disabled={issueMutation.isPending || !issueBookId || !issueStudentId || !issueDueDate}
            className={btnPrimary}
          >
            {issueMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <BookOpen size={15} />}
            Issue book
          </button>
          {issueError && (
            <p className="text-sm text-red-700 flex items-center gap-1">
              <AlertCircle size={14} /> {issueError}
            </p>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3">
            Loans {issuedLoans.length > 0 && <span className="text-sm font-normal text-gray-500">({issuedLoans.length} out now)</span>}
          </h2>
          {loansLoading ? (
            <TableSkeleton />
          ) : loans.length === 0 ? (
            <p className="text-sm text-gray-600">No books issued yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Book</th>
                    <th className="py-2 pr-2">Student</th>
                    <th className="py-2 pr-2">Issued</th>
                    <th className="py-2 pr-2">Due</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2 pr-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.map((l: any) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="py-2 pr-2 font-medium">{l.bookTitle}</td>
                      <td className="py-2 pr-2">{l.studentName}</td>
                      <td className="py-2 pr-2">{formatDate(l.issuedAt)}</td>
                      <td className="py-2 pr-2">{formatDate(l.dueDate)}</td>
                      <td className="py-2 pr-2">
                        {l.status === "returned" ? (
                          <span className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-xs font-semibold">Returned {formatDate(l.returnedAt)}</span>
                        ) : l.isOverdue ? (
                          <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded text-xs font-semibold">Overdue {l.daysOverdue}d</span>
                        ) : (
                          <span className="bg-green-100 text-green-800 px-2 py-0.5 rounded text-xs font-semibold">Issued</span>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        {l.status === "issued" && (
                          <button
                            onClick={() => returnMutation.mutate(l.id)}
                            disabled={returnMutation.isPending}
                            className="px-3 py-1.5 rounded border text-xs font-semibold flex items-center gap-1 hover:bg-gray-50 disabled:opacity-50"
                          >
                            <Undo2 size={13} /> Return
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <ConfirmDeleteModal
        isOpen={!!bookToDelete}
        title="Delete book"
        description="Remove this book from the catalogue? Books with copies still out on loan cannot be deleted."
        itemName={bookToDelete?.title}
        isDeleting={deleteMutation.isPending}
        onCancel={() => setBookToDelete(null)}
        onConfirm={() => bookToDelete && deleteMutation.mutate(bookToDelete.id)}
      />
    </RequirePermission>
  );
}
