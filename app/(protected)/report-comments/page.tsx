// N19 — /report-comments never existed as a page (404). It now redirects to
// the teacher-facing Report Comments page at /teacher/report-comments.
import { redirect } from "next/navigation";

export default function ReportCommentsRedirect() {
  redirect("/teacher/report-comments");
}
