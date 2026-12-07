"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, FileText, Save, Search, MessageSquare, AlertTriangle, Trash2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useStudents } from "@/hooks/useStudents";
import { useToast } from "@/components/ToastProvider";
import apiClient from "@/lib/api/client";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";
import { sortCommentsNewestFirst, latestComment } from "@/lib/report-comments/comments";
import type { StudentComment } from "@/entities/student.entity";

// N19 — teacher-facing Report Comments page. /teacher/report-comments and
// /report-comments both 404'd; teacher remarks only existed inside the Report
// Card preview. This page lists every student with their saved report
// comments (student.comments, newest first) and lets a teacher add a remark
// via the existing PUT /api/v1/students/[id]/comment endpoint — no new
// backend was needed.

function formatCommentDate(value: string | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

function StudentCommentCard({ student }: { student: any }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [commentToDelete, setCommentToDelete] = useState<StudentComment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const comments: StudentComment[] = sortCommentsNewestFirst(student.comments || []);
  const latest = latestComment(student.comments || []);
  const shownComments = expanded ? comments : comments.slice(0, 2);

  const saveComment = async () => {
    const text = draft.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      await apiClient.put(`/students/${student.id}/comment`, { comment: text });
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      showToast("Comment saved to student profile!", "success");
    } catch (err) {
      showToast(extractErrorMessage(err, "Failed to save comment."), "error");
    } finally {
      setSaving(false);
    }
  };

  const deleteComment = async () => {
    if (!commentToDelete || deleting) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/students/${student.id}/comment?commentId=${commentToDelete.id}`);
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      showToast("Comment deleted.", "success");
    } catch (err) {
      showToast(extractErrorMessage(err, "Failed to delete comment."), "error");
    } finally {
      setDeleting(false);
      setCommentToDelete(null);
    }
  };

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-bold text-gray-900">{student.fullName || student.name || "N/A"}</p>
          <p className="text-xs text-gray-500 mt-0.5">
            {formatClassLabel(student.classGrade)} {student.section ? `• Section ${student.section}` : ""}
            {student.rollNumber !== undefined && student.rollNumber !== null ? ` • Roll ${student.rollNumber}` : ""}
          </p>
        </div>
        <span className="text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full font-bold">
          {comments.length === 0 ? "No comments yet" : `${comments.length} comment${comments.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {latest ? (
        <div className="bg-gray-50 border border-gray-100 rounded-xl p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">Latest remark</p>
            <RequirePermission permissions={[PERMISSIONS.students.update]}>
              <button
                type="button"
                onClick={() => setCommentToDelete(latest)}
                title="Delete this comment"
                className="bg-red-50 text-red-500 p-1.5 rounded-lg hover:bg-red-100 shrink-0"
              >
                <Trash2 size={15} />
              </button>
            </RequirePermission>
          </div>
          <p className="text-sm text-gray-800 leading-relaxed">{latest.comment}</p>
          <p className="text-[11px] text-gray-400 mt-1">{formatCommentDate(latest.commentedAt)}</p>
        </div>
      ) : (
        <p className="text-sm text-gray-400">No report comments for this student yet.</p>
      )}

      {comments.length > 1 && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="text-xs font-bold text-blue-600 hover:text-blue-800"
        >
          {expanded ? "Show fewer comments" : `Show all ${comments.length} comments`}
        </button>
      )}

      {expanded && comments.length > 1 && (
        <div className="space-y-2">
          {/* slice(1): the latest remark is already shown above; the old
              slice(2) also hid the 2nd-newest comment, which then had no
              delete button anywhere. */}
          {shownComments.slice(1).map((c) => (
            <div key={c.id} className="border-l-2 border-blue-200 pl-3 py-1 flex items-start justify-between gap-2">
              <div>
                <p className="text-sm text-gray-800 leading-relaxed">{c.comment}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{formatCommentDate(c.commentedAt)}</p>
              </div>
              <RequirePermission permissions={[PERMISSIONS.students.update]}>
                <button
                  type="button"
                  onClick={() => setCommentToDelete(c)}
                  title="Delete this comment"
                  className="bg-red-50 text-red-500 p-1.5 rounded-lg hover:bg-red-100 shrink-0"
                >
                  <Trash2 size={15} />
                </button>
              </RequirePermission>
            </div>
          ))}
        </div>
      )}

      <RequirePermission permissions={[PERMISSIONS.students.update]}>
        <div className="space-y-2">
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a report remark for this student..."
            className="w-full border border-gray-300 rounded-xl p-3 bg-gray-50 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="button"
            onClick={saveComment}
            disabled={!draft.trim() || saving}
            className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl font-bold flex items-center gap-2 transition disabled:opacity-50 text-sm"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            Save Comment
          </button>
        </div>
      </RequirePermission>

      <ConfirmDeleteModal
        isOpen={!!commentToDelete}
        title="Delete Report Comment"
        description="Are you sure you want to delete this report comment? It will be removed from the student profile."
        itemName={commentToDelete ? commentToDelete.comment.slice(0, 200) : undefined}
        isDeleting={deleting}
        onConfirm={deleteComment}
        onCancel={() => setCommentToDelete(null)}
      />
    </div>
  );
}

export default function TeacherReportCommentsPage() {
  const { data: students = [], isLoading } = useStudents();
  const [search, setSearch] = useState("");

  const query = search.toLowerCase().trim();
  const filtered = (students as any[]).filter((s: any) => {
    if (!query) return true;
    const haystack = `${s.fullName || s.name || ""} ${s.classGrade || ""} ${s.section || ""}`.toLowerCase();
    return haystack.includes(query);
  });
  const totalComments = (students as any[]).reduce(
    (sum: number, s: any) => sum + (Array.isArray(s.comments) ? s.comments.length : 0),
    0
  );

  if (isLoading) {
    return (
      <div className="flex h-[70vh] items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={40} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3 border-b pb-4">
        <FileText size={32} className="text-blue-600" />
        <div>
          <h1 className="text-2xl font-black text-gray-900">Report Comments</h1>
          <p className="text-gray-500 text-sm">
            Teacher remarks for every student — {filtered.length} student{filtered.length === 1 ? "" : "s"} • {totalComments} comment{totalComments === 1 ? "" : "s"} saved
          </p>
        </div>
      </div>

      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by student name, class or section..."
          className="w-full pl-11 pr-4 py-3 border border-gray-300 rounded-xl bg-gray-50 text-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400">
          <MessageSquare size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm font-medium">
            {query ? "No students match your search." : "No students found."}
          </p>
        </div>
      ) : totalComments === 0 && !query ? (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3 text-amber-900">
          <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={20} />
          <p className="text-sm font-medium">
            No report comments saved yet. Pick a student below and write their first remark — it is saved to the student profile and shows on the report card.
          </p>
        </div>
      ) : null}

      <div className="space-y-4">
        {filtered.map((s: any) => (
          <StudentCommentCard key={s.id} student={s} />
        ))}
      </div>
    </div>
  );
}
