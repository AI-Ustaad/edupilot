// lib/auth/roles.ts
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: [
    "students.view", "students.create", "students.update", "students.delete",
    "staff.view", "staff.create", "staff.update", "staff.delete",
    // Departments create/delete gate on staff.manage (13 Dec write-test:
    // no role held it, so Add department 403'd for everyone incl. admin).
    "staff.manage",
    "fees.view", "fees.create", "fees.update", "fees.delete",
    // Fee-ledger archive button (Dec 2026): the ledger gates its Trash2
    // action on PERMISSIONS.fees.manage, but no role held fees.manage, so
    // the button never rendered for anyone — not even Super Admin — and
    // pending rows could not be archived (same bug class as B11/syllabus).
    "fees.manage",
    "attendance.view", "attendance.create", "attendance.update", "attendance.delete", "attendance.mark",
    "classes.view", "classes.create", "classes.update", "classes.delete", "classes.manage",
    // parents.update gates the admin parent password reset (item 9): same
    // admin-only level as parents.create / parents.delete. No non-admin
    // role holds it, so a reset can never be done by teacher/parent/etc.
    "parents.view", "parents.create", "parents.update", "parents.manage", "parents.delete",
    "dashboard.view", "analytics.view",
    "settings.view", "settings.update", "settings.manage",
    // Academic years: creation gates on academicYear.create and the
    // Set Current action on academicYear.update, but no role held any
    // academicYear.* permission — even admin got 403 (same bug class
    // as B11/syllabus). Admin-only; no other role holds these.
    "academicYear.view", "academicYear.create", "academicYear.update", "academicYear.delete", "academicYear.manage",
    "billing.view", "billing.create", "billing.update", "billing.manage",
    "users.view", "users.create", "users.update", "users.delete",
    "audit.view",
    "ledger.view",
    "buses.view", "buses.create", "buses.update", "buses.delete",
    // Transport (Dec 2026, feature #8): routes / drivers / boarding.
    // Same bug class as B11/syllabus — the Transport admin page and its
    // API routes gate on these, so the role must hold them.
    "transport.view", "transport.create", "transport.update", "transport.delete", "transport.mark", "transport.manage",
    "homework.create", "homework.view", "homework.update", "homework.delete",
    "assignments.view", "assignments.create", "assignments.grade", "assignments.delete",
    "quizzes.view", "quizzes.create", "quizzes.grade", "quizzes.delete",
    "lessonPlans.create", "lessonPlans.view", "lessonPlans.delete",
    "videoLectures.view", "videoLectures.create", "videoLectures.delete",
    // B11 rework (27 Nov): PR #20 added withPermission(PERMISSIONS.syllabus.create)
    // to POST /api/v1/syllabus, but no role held any syllabus.* permission, so
    // even ADMIN got 403 "Forbidden: Insufficient permissions" on save (and the
    // [id] route's syllabus.update / syllabus.delete gates failed the same way).
    // The client form rendered anyway because the page gates on settings.manage
    // and the menu on academics.view, which admin does hold.
    "syllabus.view", "syllabus.create", "syllabus.update", "syllabus.delete",
    "bookCenter.view", "bookCenter.create", "bookCenter.update", "bookCenter.delete",
    // Library (Dec 2026, feature #7): the Library admin page and its API
    // routes gate on these, so the role must hold them. Same bug class as
    // B11/syllabus — a gate no role holds 403s everyone.
    "library.view", "library.create", "library.update", "library.delete", "library.manage",
    "behavior.view", "behavior.create", "behavior.delete",
    "skills.view", "skills.create",
    "ai.view", "chat.send", "chat.view",
    "admissions", "admissions.view", "admissions.create", "admissions.update", "admissions.delete", "admissions.manage",
    "leaveRequests", "leaveRequests.view", "leaveRequests.create", "leaveRequests.update", "leaveRequests.delete", "leaveRequests.manage",
    "leaves.view", "leaves.create", "leaves.update", "leaves.delete", "leaves.manage",
    // Adjustment Periods (Dec 2026): auto-assignment on leave approval.
    // Same bug class as B11/syllabus and parents.delete — the Adjustments
    // page and its API routes gate on these, so the role must hold them.
    "adjustments.view", "adjustments.manage",
    // Parent email alerts (Dec 2026, feature #2): the Email Alerts admin
    // page and its API routes gate on these, so the role must hold them.
    // Same bug class as B11/syllabus — a gate no role holds 403s everyone.
    "alerts.view", "alerts.manage",
    // Report builder + scheduled reports + early-warning (Dec 2026,
    // Top 10 #10): the Reports admin page and its API routes gate on
    // reports.*, so the role must hold them (same bug class as above).
    "reports.view", "reports.create", "reports.update", "reports.delete",
    "reports.generate", "reports.export",
    // Student health records (Dec 2026, feature #4): admin full access;
    // teacher/parent reads are class-scoped / own-child-scoped in
    // HealthService, on top of these permission gates.
    "health.view", "health.manage",
    "aiExamGenerator", "aiTimetable",
    "academics.view", "academics.manage",
    "exams.view", "exams.create", "exams.update", "exams.delete",
    "marks.view", "marks.create", "marks.update", "marks.delete",
    // Transcripts, certificates & ID cards (Dec 2026, Top 10 #5 / F5):
    // the /transcripts page gates on transcripts.view and its APIs on
    // certificates.generate / idCards.generate, but no role held any of
    // them — the page rendered blank and every download 403'd for every
    // role including admin (same bug class as B11/syllabus). Admin holds
    // all three; generation stays admin-only.
    "transcripts.view",
    "certificates.generate",
    "idCards.generate",
    // Online fee payments (Dec 2026, Top 10 #3): the admin Online
    // Payments page and its plan/config/transaction APIs gate on
    // payments.*, but no role held any of them — the page rendered blank
    // and every call 403'd for every role including admin (same bug class
    // as B11/syllabus). The page also had no sidebar entry (10 Dec 2026
    // re-audit #13), so instalments + reminders were unreachable.
    "payments.view", "payments.create", "payments.update", "payments.delete", "payments.manage",
    "payroll.view", "payroll.manage",
    "leave.view", "leave.manage",
    "finance.view", "finance.create", "finance.update", "finance.delete",
    "timetable.view", "timetable.create", "timetable.delete", // delete gate held by no role before 13 Dec write-test
    "operations.view", "operations.manage",
    "communication.view", "communication.send", "communication.manage",
    "subscriptions.view", "subscriptions.create", "subscriptions.update",
    "featureFlags.view", "featureFlags.update",
  ],
  teacher: [
    "students.view",
    "classes.view",
    "attendance.view", "attendance.create", "attendance.update", "attendance.mark",
    "dashboard.view", "analytics.view",
    "homework.create", "homework.view", "homework.update", "homework.delete",
    "assignments.view", "assignments.create", "assignments.grade", "assignments.delete",
    "quizzes.view", "quizzes.create", "quizzes.delete",
    "lessonPlans.create", "lessonPlans.view", "lessonPlans.delete",
    "videoLectures.view", "videoLectures.create", "videoLectures.delete",
    "bookCenter.view",
    "behavior.view", "behavior.create", "behavior.delete",
    "skills.view", "skills.create",
    "ai.view", "chat.send", "chat.view",
    "exams.view", "marks.view", "marks.create", "marks.update",
    "timetable.view",
    "communication.send",
    // Student health records (feature #4): class-scoped read only — the
    // service checks the student is in the teacher's assigned classes.
    "health.view",
  ],
  accountant: [
    "fees.view", "fees.create", "fees.update",
    "billing.view",
    "ledger.view",
    "dashboard.view", "analytics.view",
  ],
  parent: [
    // NOTE: parents.manage is intentionally NOT held — it gates the admin
    // Parents Directory (page + API + menu). A parent holding it could open
    // the full guardians directory and see other families' contact details.
    "parents.view",
    "chat.send", "chat.view",
    // Student health records (feature #4): own-child read only — the
    // service checks isParentOf for every student requested.
    "health.view",
  ],
  student: [
    "students.view",
    "ai.view",
    "chat.send",
    "chat.view",
  ],
};

// These are canonical role names produced by the auth/tenant layer. They are
// operationally school administrators and must not be rejected solely because
// the permission table used its legacy `admin` key.
ROLE_PERMISSIONS.schoolAdmin = [...ROLE_PERMISSIONS.admin];
ROLE_PERMISSIONS.superAdmin = [...ROLE_PERMISSIONS.admin];
ROLE_PERMISSIONS.super_admin = [...ROLE_PERMISSIONS.admin];
// Audit 27 Dec 2026: "super-admin" (hyphen) and "principal" are known
// administrator spellings (menu normalizer + rbac-guard accept them) but
// had NO entry here, so server withPermission and client usePermission
// returned zero permissions — Student 360 showed "Access Denied – admin
// role required" to a signed-in admin.
ROLE_PERMISSIONS["super-admin"] = [...ROLE_PERMISSIONS.admin];
ROLE_PERMISSIONS.principal = [...ROLE_PERMISSIONS.admin];

export type Role = keyof typeof ROLE_PERMISSIONS;
