// entities/admission-application.entity.ts
//
// Online admissions portal (Top 10 feature #9): an application is a
// prospective student's request for admission. It lives in its own
// `admission_applications` collection — separate from the `students`
// collection — until an admin enrols it, at which point
// AdmissionsPortalService creates the real student via StudentService.
//
// CRM pipeline (forward-only, rejection exits at any pre-approval stage):
//   new -> contacted -> documents -> approved -> enrolled
//   new/contacted/documents -> rejected (terminal)
//   approved -> enrolled ONLY via the enroll action (which creates the
//   student first); a plain stage move to "enrolled" is refused so an
//   application can never become "enrolled" without approval + a student
//   record. rejected and enrolled are terminal.

// Gap point 4 (Dec 2026): full CRM pipeline — inquiry(new) -> contacted
// -> visit -> test -> documents -> offer(approved) -> enrolled, lost
// (rejected) exits any pre-offer stage. Legacy stage names kept so
// existing records/tracker keep working.
export const ADMISSION_STAGES = [
  "new",
  "contacted",
  "visit",
  "test",
  "documents",
  "approved",
  "rejected",
  "enrolled",
] as const;

export type AdmissionApplicationStage = (typeof ADMISSION_STAGES)[number];

export const ADMISSION_STAGE_TRANSITIONS: Record<
  AdmissionApplicationStage,
  AdmissionApplicationStage[]
> = {
  new: ["contacted", "visit", "rejected"],
  contacted: ["visit", "test", "documents", "rejected"],
  visit: ["test", "documents", "rejected"],
  test: ["documents", "approved", "rejected"],
  documents: ["approved", "rejected"],
  approved: ["enrolled"],
  rejected: [],
  enrolled: [],
};

/** Human label for a pipeline stage (admin board + public tracker). */
export const ADMISSION_STAGE_LABELS: Record<AdmissionApplicationStage, string> = {
  new: "Inquiry",
  contacted: "Contacted",
  visit: "Visit",
  test: "Test",
  documents: "Documents",
  approved: "Offer",
  rejected: "Lost",
  enrolled: "Enrolled",
};

/** Ordered stages shown on the public status tracker. */
export const ADMISSION_TRACKER_STAGES: AdmissionApplicationStage[] = [
  "new",
  "contacted",
  "visit",
  "test",
  "documents",
  "approved",
  "enrolled",
];

/**
 * True when the pipeline allows a move from `from` to `to`.
 * Same-stage is NOT a transition (the service treats it as a no-op).
 * "enrolled" is reachable in the map only from "approved" — and the
 * service additionally forces that move through enroll(), never moveStage().
 */
export function isValidStageTransition(
  from: AdmissionApplicationStage,
  to: AdmissionApplicationStage
): boolean {
  if (from === to) return false;
  return (ADMISSION_STAGE_TRANSITIONS[from] ?? []).includes(to);
}

export interface ApplicationNote {
  id: string;
  /** Note text, as typed by the admin. */
  text: string;
  /** Pipeline stage the application was in when the note was written. */
  stage: AdmissionApplicationStage;
  authorId: string;
  authorName?: string;
  createdAt: string;
}

export interface AdmissionApplication {
  id: string;
  tenantId: string;
  /** Public tracking code = the Firestore document id (unguessable). */
  applicationId: string;
  studentFirstName: string;
  studentLastName: string;
  dateOfBirth: string;
  gender: "Male" | "Female" | "Other";
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  /** Canonical class label, e.g. "Class 5". */
  classAppliedFor: string;
  previousSchool: string;
  address: string;
  source: string;
  followUpDate?: string | null;
  stage: AdmissionApplicationStage;
  notes: ApplicationNote[];
  /** Set on enrolment: the created student document id. */
  studentId?: string | null;
  enrolledAt?: string | null;
  submittedAt: string;
  updatedAt: string;
  updatedBy?: string | null;
}

/** Input accepted by the public application form (before normalisation). */
export interface PublicApplicationInput {
  studentFirstName: string;
  studentLastName?: string;
  dateOfBirth?: string;
  gender?: "Male" | "Female" | "Other";
  guardianName: string;
  guardianRelation?: string;
  guardianPhone: string;
  guardianEmail: string;
  classAppliedFor: string;
  previousSchool?: string;
  address?: string;
}

/** What the public status tracker may see — never guardian contact details. */
export interface PublicApplicationStatus {
  applicationId: string;
  studentName: string;
  classAppliedFor: string;
  stage: AdmissionApplicationStage;
  submittedAt: string;
  updatedAt: string;
}

/**
 * Strip an application down to the public status view. Guardian phone,
 * email, address, date of birth and internal notes are never exposed to
 * the unauthenticated tracker — the application ID is the only credential,
 * and it must not unlock the family's contact details.
 */
export function toPublicApplicationStatus(
  app: AdmissionApplication
): PublicApplicationStatus {
  return {
    applicationId: app.applicationId,
    studentName: `${app.studentFirstName} ${app.studentLastName}`.trim(),
    classAppliedFor: app.classAppliedFor,
    stage: app.stage,
    submittedAt: app.submittedAt,
    updatedAt: app.updatedAt,
  };
}
