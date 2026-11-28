// lib/report-comments/comments.ts
// N19 — helpers for the teacher-facing Report Comments page.
// Student remarks live on the student document as `comments: StudentComment[]`
// (see StudentService.addComment); the list is append-only, so the page must
// order them newest-first itself instead of trusting insertion order.
import type { StudentComment } from "@/entities/student.entity";

function commentTime(c: StudentComment): number {
  if (!c?.commentedAt) return Number.NEGATIVE_INFINITY;
  const t = new Date(c.commentedAt).getTime();
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/** Newest first; comments with a missing/unparseable date sort last. Never mutates the input. */
export function sortCommentsNewestFirst(
  comments: StudentComment[] | undefined | null
): StudentComment[] {
  if (!comments || comments.length === 0) return [];
  return [...comments].sort((a, b) => commentTime(b) - commentTime(a));
}

/** The single most recent comment, or undefined when there are none. */
export function latestComment(
  comments: StudentComment[] | undefined | null
): StudentComment | undefined {
  return sortCommentsNewestFirst(comments)[0];
}
