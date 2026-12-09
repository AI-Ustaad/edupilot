// types/teacher.ts
// Teacher module domain types: Assignments, Lesson Plans, Books, Behavior

// ─── Assignment ──────────────────────────────────────────────
export interface Assignment {
  id: string;
  tenantId: string;
  title: string;
  description?: string;
  classGrade: string;
  section: string;
  subject: string;
  dueDate?: string | null;
  /** Total marks the assignment is graded out of. Defaults to 100. */
  totalMarks?: number;
  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

export type AssignmentSubmissionStatus = "assigned" | "submitted" | "graded";

export interface AssignmentSubmission {
  id: string;
  tenantId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  fileUrl: string;
  fileName: string;
  /** Text submission (alternative to a file). */
  textContent?: string;
  /** assigned → submitted → graded; teacher `reopen` resets to assigned. */
  status?: AssignmentSubmissionStatus;
  submittedAt?: Date | string | null;
  /** True when submitted after the assignment due date. */
  late?: boolean;
  marksObtained?: number | null;
  feedback?: string;
  gradedBy?: string | null;
  gradedAt?: Date | string | null;
  submittedBy: string;
  createdAt: Date;
}

// ─── Lesson Plan ─────────────────────────────────────────────
export interface LessonPlan {
  id: string;
  tenantId: string;
  date: string;
  topic: string;
  objective: string;
  materials?: string;
  notes?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

// ─── Book ────────────────────────────────────────────────────
// Smart Book Center model (digital catalogue). The Library feature (#7)
// reuses this model for the physical catalogue: `category` groups books
// on the shelf, and `totalCopies` / `availableCopies` track physical
// stock. All three are optional so existing digital-only books (no stock)
// keep working untouched — a book with no totalCopies simply cannot be
// issued.
export interface Book {
  id: string;
  tenantId: string;
  title: string;
  author?: string;
  subject?: string;
  classGrade?: string;
  isbn?: string;
  publisher?: string;
  description?: string;
  category?: string;
  totalCopies?: number;
  availableCopies?: number;
  createdAt: Date;
  updatedAt?: Date;
}

// ─── Behavior Log ────────────────────────────────────────────
export interface BehaviorLog {
  id: string;
  tenantId: string;
  studentId: string;
  points: number;
  reason: string;
  recordedBy: string;
  // B14 (N15) — client-generated idempotency key, stored so a retried submit
  // with the same key is recognised as a duplicate and skipped.
  idempotencyKey?: string;
  createdAt: Date;
}
