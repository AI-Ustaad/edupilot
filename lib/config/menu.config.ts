// lib/config/menu.config.ts
import type { LucideIcon } from "lucide-react";
import { isSuperAdmin, isTenantAdmin } from "@/lib/auth/rbac-guard";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";
import {
  LayoutDashboard,
  Users,
  BookOpen,
  UserCircle,
  ClipboardCheck,
  Wallet,
  Clock,
  Settings,
  GraduationCap,
  DollarSign,
  Calendar,
  FileText,
  Heart,
  CreditCard,
  Sparkles,
  Bus,
  CalendarDays,
  CalendarClock,
  Bot,
  Film,
  Send,
  Star,
  HeartPulse,
  PlusCircle,
  Building2,
  School,
  Activity,
  ShieldCheck,
  ToggleRight,
  Palette,
  Lock,
  History,
  TrendingUp,
  Award,
  FileQuestion,
  BrainCircuit,
  Mail,
  MessageSquare,
  ScanLine,
  Compass,
  Package,
  ArrowLeftRight,
} from "lucide-react";

export interface MenuItemDef {
  id: string;
  name: string;
  icon: LucideIcon;
  path: string;
  requiredPermission?: string;
  featureFlag?: string;
  /**
   * Item D (Phase B, 11 Dec 2026): audience restriction, checked before
   * the tenant-admin bypass and before permissions. Permissions alone
   * cannot scope navigation — the parent role's health.view/chat.send
   * (meant for their own child / teacher chat) also matched the admin
   * Health Records, Teacher Chat, Class Health and AI Assistant items,
   * so parents saw teacher/admin sections. Items with allowedRoles are
   * visible only to those roles, whoever else holds the permission.
   */
  allowedRoles?: string[];
}

export interface MenuGroupDef {
  title: string;
  icon: LucideIcon;
  key: string | null;
  items: MenuItemDef[];
}

export const ALL_MENU_GROUPS: MenuGroupDef[] = [
  // ── Command Center ────────────────────────
  {
    title: "Command Center",
    icon: LayoutDashboard,
    key: null,
    items: [
      {
        id: "dashboard",
        name: "Dashboard",
        icon: LayoutDashboard,
        path: "/dashboard",
        requiredPermission: "analytics.view",
      },
      {
        id: "analytics",
        name: "Analytics",
        icon: TrendingUp,
        path: "/admin/analytics",
        requiredPermission: "analytics.view",
      },
      {
        // Top 10 #10 (PR #103): the report builder + scheduled reports +
        // early-warning page existed at /admin/reports with its APIs, but
        // had no sidebar entry — both 10 Dec 2026 audits found no report
        // builder in any menu. Wire it next to Analytics.
        id: "report-builder",
        name: "Report Builder",
        icon: FileText,
        path: "/admin/reports",
        requiredPermission: "reports.view",
      },
      {
        id: "config-dashboard",
        name: "Configuration Dashboard",
        icon: Activity,
        path: "/admin/configuration-dashboard",
        requiredPermission: "settings.manage",
      },
    ],
  },
  // ── Students ──────────────────────────────
  {
    title: "Students",
    icon: Users,
    key: "students",
    items: [
      {
        id: "students",
        name: "Students",
        icon: Users,
        path: "/students",
        requiredPermission: "students.view",
      },
      {
        id: "add-student",
        name: "Add Student",
        icon: PlusCircle,
        path: "/students/add",
        requiredPermission: "students.create",
      },
      {
        id: "student-360",
        name: "Student 360",
        icon: Activity,
        path: "/student-profile",
        requiredPermission: "students.view",
      },
      {
        id: "ocr-admission",
        name: "OCR Admission",
        icon: ScanLine,
        path: "/students/ocr-admission",
        requiredPermission: "students.create",
      },
      {
        id: "admissions",
        name: "Admissions",
        icon: FileText,
        path: "/admin/admissions",
        requiredPermission: "students.create",
        featureFlag: "admissions",
      },
      {
        id: "health-records",
        name: "Health Records",
        icon: HeartPulse,
        path: "/admin/health",
        requiredPermission: "health.view",
      },
      {
        id: "promote",
        name: "Promote Students",
        icon: GraduationCap,
        path: "/admin/promote",
        requiredPermission: "students.update",
      },
    ],
  },
  // ── Academic ──────────────────────────────
  {
    title: "Academic",
    icon: BookOpen,
    key: "academic",
    items: [
      {
        id: "classes",
        name: "Classes",
        icon: GraduationCap,
        path: "/classes",
        requiredPermission: "settings.manage",
      },
      {
        id: "sections",
        name: "Sections & Allocation",
        icon: BookOpen,
        path: "/admin/sections",
        requiredPermission: "settings.manage",
      },
      {
        id: "syllabus",
        name: "Admin Syllabus",
        icon: FileText,
        path: "/admin/syllabus",
        requiredPermission: "settings.manage",
      },
      {
        id: "course-syllabus",
        name: "Course Syllabus",
        icon: FileText,
        path: "/syllabus",
        requiredPermission: "academics.view",
      },
      {
        id: "library",
        name: "Library",
        icon: BookOpen,
        path: "/admin/library",
        requiredPermission: "library.view",
      },
      {
        id: "exams-mgmt",
        name: "Exams",
        icon: Award,
        path: "/exams",
        requiredPermission: "exams.view",
      },
      {
        // F5: the Transcripts, Certificates & ID Cards page existed (with
        // GPA, certificate and ID-card downloads) but had no menu entry —
        // it was unreachable from navigation, so live verification found
        // no certificates/ID-cards module and no GPA anywhere.
        id: "transcripts",
        name: "Transcripts & Certificates",
        icon: GraduationCap,
        path: "/transcripts",
        requiredPermission: "transcripts.view",
      },
      {
        id: "academic-year",
        name: "Academic Year",
        icon: Calendar,
        path: "/admin/academic-year",
        requiredPermission: "settings.manage",
      },
      {
        id: "timetable",
        name: "Timetable",
        icon: Clock,
        path: "/timetable",
        requiredPermission: "timetable.view",
      },
      {
        id: "video-library",
        name: "Video Library",
        icon: Film,
        path: "/video-lectures",
        requiredPermission: "videoLectures.view",
      },
      {
        id: "study-center",
        name: "Study Center",
        icon: Compass,
        path: "/study-center",
        requiredPermission: "students.view",
      },
    ],
  },
  // ── Finance ───────────────────────────────
  {
    title: "Finance",
    icon: DollarSign,
    key: "finance",
    items: [
      {
        id: "fees",
        name: "Fees & Ledger",
        icon: Wallet,
        path: "/fees",
        requiredPermission: "fees.view",
      },
      {
        id: "billing",
        name: "Billing & Subscription",
        icon: CreditCard,
        path: "/settings/billing",
        requiredPermission: "billing.view",
      },
      {
        // 10 Dec 2026 re-audit #13: the instalments + reminders UI lives on
        // /admin/payments (PR #104) but had no sidebar entry, so the fee
        // flow showed no instalment or reminder UI anywhere reachable.
        id: "online-payments",
        name: "Online Payments",
        icon: CalendarClock,
        path: "/admin/payments",
        requiredPermission: "payments.view",
      },
      {
        // Gap points 2-10 (Dec 2026): fee rails, defaulters/challan,
        // BISE pack, compliance, academy mode, free WhatsApp.
        id: "gap-tools",
        name: "Growth Tools",
        icon: CalendarClock,
        path: "/admin/gap-tools",
        requiredPermission: "fees.view",
      },
    ],
  },
  // ── Operations ────────────────────────────
  {
    title: "Operations",
    icon: Clock,
    key: "operations",
    items: [
      {
        id: "attendance",
        name: "Student Attendance",
        icon: ClipboardCheck,
        path: "/attendance",
        requiredPermission: "attendance.view",
      },
      {
        id: "staff-attendance",
        name: "Staff Attendance",
        icon: ClipboardCheck,
        path: "/staff-attendance",
        requiredPermission: "attendance.view",
      },
      {
        id: "buses",
        name: "Buses",
        icon: Bus,
        path: "/admin/buses",
        requiredPermission: "buses.view",
        featureFlag: "transport",
      },
      {
        id: "transport",
        name: "Transport",
        icon: Bus,
        path: "/admin/transport",
        requiredPermission: "transport.view",
        featureFlag: "transport",
      },
    ],
  },
  // ── Staff ─────────────────────────────────
  {
    title: "Staff",
    icon: UserCircle,
    key: "staff",
    items: [
      {
        id: "staff-management",
        name: "Staff Management",
        icon: UserCircle,
        path: "/staff",
        requiredPermission: "staff.view",
      },
      {
        id: "add-staff",
        name: "Add Staff",
        icon: PlusCircle,
        path: "/staff/add",
        requiredPermission: "staff.create",
      },
      {
        id: "payroll",
        name: "Payroll",
        icon: DollarSign,
        path: "/payroll",
        requiredPermission: "staff.view",
      },
      {
        id: "staff-ocr",
        name: "Staff OCR",
        icon: ScanLine,
        path: "/staff/ocr",
        requiredPermission: "staff.create",
      },
      {
        id: "departments",
        name: "Departments",
        icon: Building2,
        path: "/staff/departments",
        requiredPermission: "staff.view",
      },
      {
        id: "leave-requests",
        name: "Leave Requests",
        icon: CalendarDays,
        path: "/leave-requests",
        requiredPermission: "leave.manage",
      },
      {
        id: "adjustments",
        name: "Adjustment Periods",
        icon: ArrowLeftRight,
        path: "/adjustments",
        requiredPermission: "adjustments.view",
      },
    ],
  },
  // ── Teacher Tools ─────────────────────────
  {
    title: "Teacher Tools",
    icon: BookOpen,
    key: "teacher",
    items: [
      {
        id: "homework",
        name: "Homework",
        icon: FileText,
        path: "/teacher/homework",
        requiredPermission: "homework.create",
      },
      {
        id: "assignments",
        name: "Assignments",
        icon: FileText,
        path: "/teacher/assignments",
        requiredPermission: "assignments.create",
      },
      {
        id: "quizzes",
        name: "Quizzes",
        icon: FileQuestion,
        path: "/teacher/quizzes",
        requiredPermission: "quizzes.create",
      },
      {
        id: "lesson-plans",
        name: "Lesson Plans",
        icon: Calendar,
        path: "/teacher/lesson-plans",
        requiredPermission: "lessonPlans.create",
      },
      {
        id: "book-center",
        name: "Book Center",
        icon: BookOpen,
        path: "/teacher/book-center",
        requiredPermission: "bookCenter.view",
        featureFlag: "bookCenter",
      },
      {
        id: "manage-books",
        name: "Manage Books",
        icon: FileText,
        path: "/teacher/manage-books",
        requiredPermission: "bookCenter.create",
        featureFlag: "bookCenter",
      },
      {
        id: "exam-center",
        name: "Exam Center",
        icon: Award,
        path: "/teacher/exam-center",
        requiredPermission: "exams.view",
        featureFlag: "examCenter",
      },
      {
        id: "marks-entry",
        name: "Marks Entry",
        icon: FileText,
        path: "/marks",
        requiredPermission: "marks.create",
      },
      {
        id: "exam-results",
        name: "Exam Results",
        icon: TrendingUp,
        path: "/result",
        requiredPermission: "exams.view",
      },
      {
        id: "video-lectures",
        name: "Video Lectures",
        icon: Film,
        path: "/teacher/video-lectures",
        requiredPermission: "videoLectures.create",
        featureFlag: "videoLectures",
      },
      {
        id: "chat",
        name: "Chat",
        icon: Send,
        path: "/teacher/chat",
        requiredPermission: "chat.send",
      },
      {
        id: "skills",
        name: "Skills",
        icon: Star,
        path: "/teacher/skills",
        requiredPermission: "skills.view",
        featureFlag: "skills",
      },
      {
        id: "behavior",
        name: "Behavior Points",
        icon: PlusCircle,
        path: "/teacher/behavior",
        requiredPermission: "behavior.view",
        featureFlag: "behavior",
      },
      {
        id: "report-comments-teacher",
        name: "Report Comments",
        icon: FileText,
        path: "/teacher/report-comments",
        requiredPermission: "students.view",
      },
      {
        id: "class-health",
        name: "Class Health",
        icon: HeartPulse,
        path: "/teacher/health",
        requiredPermission: "health.view",
      },
    ],
  },
  // ── AI Tools ─────────────────────────────
  {
    title: "AI Tools",
    icon: Sparkles,
    key: "aiTools",
    items: [
      {
        id: "ai-chatbot",
        name: "AI Assistant",
        icon: Bot,
        path: "/ai-chatbot",
        requiredPermission: "chat.send",
        featureFlag: "aiAssistant",
      },
      {
        id: "principal-copilot",
        name: "Principal Copilot",
        icon: BrainCircuit,
        path: "/ai/principal-copilot",
        requiredPermission: "ai.view",
      },
      {
        id: "ai-exam-questions",
        name: "AI Exam Generator",
        icon: FileQuestion,
        path: "/ai-exam-questions",
        requiredPermission: "ai.view",
        featureFlag: "aiExamGenerator",
      },
      {
        id: "ai-timetable-menu",
        name: "AI Timetable",
        icon: Sparkles,
        path: "/ai-timetable",
        requiredPermission: "ai.view",
        featureFlag: "aiTimetable",
      },
      {
        id: "report-comments",
        name: "Report Comments AI",
        icon: FileText,
        path: "/ai/report-comments",
        requiredPermission: "ai.view",
      },
      {
        id: "smart-book-center",
        name: "Smart Book Center",
        icon: BookOpen,
        path: "/ai/smart-book-center",
        requiredPermission: "ai.view",
      },
    ],
  },
  // ── Parents ──────────────────────────────
  {
    title: "Parents",
    icon: Heart,
    key: "parents",
    items: [
      {
        id: "parents-directory",
        name: "Parents Directory",
        icon: Heart,
        path: "/admin/parents",
        requiredPermission: "parents.manage",
      },
      // Item D: every /parent/* page gets a menu entry, parent-only.
      // Before this, only dashboard/chat/health were linked, so a parent
      // had no navigation to fees/attendance/results/homework/timetable
      // even though those pages exist.
      {
        id: "parent-portal",
        name: "Parent Dashboard",
        icon: Heart,
        path: "/parent/dashboard",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-attendance",
        name: "Attendance",
        icon: ClipboardCheck,
        path: "/parent/attendance",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-fees",
        name: "Fees",
        icon: Wallet,
        path: "/parent/fees",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-results",
        name: "Results",
        icon: Award,
        path: "/parent/results",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-homework",
        name: "Homework",
        icon: BookOpen,
        path: "/parent/homework",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-assignments",
        name: "Assignments",
        icon: FileText,
        path: "/parent/assignments",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-exams",
        name: "Exams",
        icon: GraduationCap,
        path: "/parent/exams",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-timetable",
        name: "Timetable",
        icon: Clock,
        path: "/parent/timetable",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-documents",
        name: "Documents",
        icon: FileText,
        path: "/parent/documents",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-library",
        name: "Library",
        icon: BookOpen,
        path: "/parent/library",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-transport",
        name: "Transport",
        icon: Bus,
        path: "/parent/transport",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "parent-chat",
        name: "Parent Chat",
        icon: MessageSquare,
        path: "/parent/chat",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
      {
        id: "child-health",
        name: "Child Health",
        icon: HeartPulse,
        path: "/parent/health",
        requiredPermission: "health.view",
        allowedRoles: ["parent"],
      },
      // Batch 3 item 3: parent profile/settings (own account + linked
      // children + change password), parent-only like the entries above.
      {
        id: "parent-profile",
        name: "My Profile",
        icon: UserCircle,
        path: "/parent/profile",
        requiredPermission: "parents.view",
        allowedRoles: ["parent"],
      },
    ],
  },
  // ── 🚀 ENTERPRISE ADMIN TOOLS ───────────────
  {
    title: "Admin Tools",
    icon: Settings,
    key: "adminTools",
    items: [
      {
        id: "school-setup",
        name: "School Setup",
        icon: School,
        path: "/admin/school-setup",
        requiredPermission: "settings.manage",
      },
      {
        id: "general-settings",
        name: "School Profile",
        icon: Building2,
        path: "/settings/general",
        requiredPermission: "settings.manage",
      },
      {
        id: "users-identity",
        name: "Users & Identity",
        icon: ShieldCheck,
        path: "/admin/users",
        requiredPermission: "settings.manage",
      },
      {
        id: "security-center",
        name: "Security Center",
        icon: Lock,
        path: "/admin/security",
        requiredPermission: "settings.manage",
      },
      {
        id: "audit-center",
        name: "Audit Center",
        icon: History,
        path: "/admin/audit",
        requiredPermission: "audit.view",
      },
      {
        id: "feature-flags",
        name: "Feature Flags",
        icon: ToggleRight,
        path: "/admin/feature-flags",
        requiredPermission: "settings.manage",
      },
      {
        id: "menu-manager",
        name: "Menu Manager",
        icon: Settings,
        path: "/admin/menu-manager",
        requiredPermission: "settings.manage",
      },
      {
        id: "whitelabel",
        name: "White Label & Branding",
        icon: Palette,
        path: "/admin/whitelabel",
        requiredPermission: "settings.manage",
      },
      {
        id: "curriculum-settings",
        name: "Curriculum Settings",
        icon: BookOpen,
        path: "/settings/curriculum",
        requiredPermission: "settings.manage",
      },
      {
        id: "school-settings",
        name: "School Settings",
        icon: Settings,
        path: "/settings",
        requiredPermission: "settings.manage",
      },
      {
        id: "addons-settings",
        name: "Addons",
        icon: Package,
        path: "/settings/addons",
        requiredPermission: "settings.manage",
      },
      {
        // F6 — the Email Alerts admin page (delivery log + test action for
        // parent email alerts, Top 10 #2) existed but had no menu entry, so
        // live verification (9 Dec 2026) found no email-alert settings UI
        // anywhere: the page was reachable only by typing /admin/alerts.
        id: "email-alerts",
        name: "Email Alerts",
        icon: Mail,
        path: "/admin/alerts",
        requiredPermission: "alerts.view",
      },
    ],
  },
  // ── Super Admin ───────────────────────────
  {
    title: "Super Admin",
    icon: ShieldCheck,
    key: "superAdmin",
    items: [
      {
        id: "superadmin-analytics",
        name: "Platform Analytics",
        icon: TrendingUp,
        path: "/super-admin/analytics",
        requiredPermission: "settings.manage",
        allowedRoles: ["superAdmin"],
      },
      {
        id: "superadmin-telemetry",
        name: "System Telemetry",
        icon: Activity,
        path: "/super-admin/telemetry",
        requiredPermission: "settings.manage",
        allowedRoles: ["superAdmin"],
      },
    ],
  },
];

/**
 * Batch 3 item 8: hard scope for the student role, analogous to the
 * parent /parent/* scope. There are no dedicated /student/* pages, so
 * students are scoped to the existing student-appropriate entries only.
 * Permission matching alone leaked staff surfaces to students: their
 * students.view matched Students / Student 360 / Teacher Report Comments
 * and ai.view matched Principal Copilot / AI Exam Generator / AI
 * Timetable. Page/API permission checks still apply on top of this
 * navigation scope.
 */
export const STUDENT_MENU_PATHS: readonly string[] = [
  "/dashboard",
  "/timetable",
  "/syllabus",
  "/video-lectures",
  "/study-center",
  "/ai-chatbot",
];

export function getFilteredMenu(
  userRole: string,
  permissions: string[],
  featureFlags: Record<string, boolean>
): MenuGroupDef[] {
  return ALL_MENU_GROUPS.map((group) => {
    const filteredItems = group.items.filter((item) => {
      // 0. Audience restriction (Item D) — before the admin bypass, so
      // parent-only pages stay out of staff menus, and a hard scope for
      // the parent role: parents only ever see /parent/* navigation,
      // even if a future staff item shares one of their permissions
      // (health.view / chat.send leaked admin+teacher items pre-fix).
      if (item.allowedRoles && !item.allowedRoles.includes(userRole)) {
        return false;
      }
      // 12 Dec 2026 audit: Super Admin items were visible to tenant
      // admins (settings.manage + tenant-admin bypass) while middleware
      // redirected them unauthorized. Platform pages are super-admin
      // only regardless of spelling or future item definitions.
      if (item.path.startsWith("/super-admin") && !isSuperAdmin(userRole)) {
        return false;
      }
      if (userRole === "parent" && !item.path.startsWith("/parent/")) {
        return false;
      }
      // Batch 3 item 8: student hard scope (see STUDENT_MENU_PATHS).
      // Allowlisted entries show regardless of the staff permission they
      // carry (e.g. Dashboard's analytics.view); feature flags still apply.
      if (userRole === "student") {
        if (!STUDENT_MENU_PATHS.includes(item.path)) {
          return false;
        }
        return !(
          item.featureFlag &&
          featureFlags.hasOwnProperty(item.featureFlag) &&
          featureFlags[item.featureFlag] === false
        );
      }

      // 1. Tenant-admin bypass — one RBAC rule for every admin spelling
      // (admin, schoolAdmin, principal, superAdmin / super_admin /
      // super-admin). Pages and APIs still enforce permissions; the menu
      // only controls navigation visibility.
      if (isTenantAdmin(userRole)) {
        return true;
      }

      // 2. Check Permission
      if (item.requiredPermission && !permissions.includes(item.requiredPermission)) {
        return false;
      }

      // 3. Check Feature Flag
      if (
        item.featureFlag &&
        featureFlags.hasOwnProperty(item.featureFlag) &&
        featureFlags[item.featureFlag] === false
      ) {
        return false;
      }
      return true;
    });
    return { ...group, items: filteredItems };
  }).filter((group) => group.items.length > 0);
}

/**
 * Canonical role spellings for menu resolution.
 *
 * The auth layer can surface the same administrator under several spellings
 * ("admin", "schoolAdmin", "superAdmin", "super_admin", "super-admin") and
 * an unresolved identity as "" / undefined / "guest" (see
 * getSessionUser: users-doc role || token role claim || "guest"). A missing
 * or unknown role must NEVER be silently coerced to a real role — the
 * protected layout used to default it to "teacher" (restricted menu) while
 * MenuService defaulted it to "superAdmin" (full menu), so the same
 * signed-in user saw two different menus depending on which code path
 * resolved the role. Normalizing here returns null for anything that is
 * not a known role, and resolveMenuForUser refuses to render a menu for it.
 */
export function normalizeMenuRole(role: string | null | undefined): string | null {
  if (!role) return null;
  const trimmed = role.trim();
  if (!trimmed) return null;
  switch (trimmed) {
    case "super-admin":
    case "super_admin":
      return "superAdmin";
    case "superAdmin":
    case "schoolAdmin":
    case "admin":
    case "principal":
    case "teacher":
    case "accountant":
    case "parent":
    case "student":
      return trimmed;
    default:
      return null;
  }
}

/** Single permission lookup for a (normalized) role. Unknown roles hold none. */
export function permissionsForMenuRole(role: string | null | undefined): string[] {
  const normalized = normalizeMenuRole(role);
  if (!normalized) return [];
  return ROLE_PERMISSIONS[normalized as keyof typeof ROLE_PERMISSIONS] || [];
}

export type MenuResolution =
  | { status: "ready"; groups: MenuGroupDef[] }
  | { status: "unresolved"; reason: "role" | "feature-flags" };

/**
 * The single menu-resolution entry point for every consumer (protected
 * layout, SidebarLayout, MenuService).
 *
 * Deterministic for a given (role, permissions, featureFlags): the same
 * inputs always yield the same item set. When the role is absent/unknown
 * or the feature flags have not finished loading yet, it returns
 * "unresolved" instead of guessing a menu — callers must render a loading
 * or error state, never a fallback menu.
 */
export function resolveMenuForUser(input: {
  role: string | null | undefined;
  permissions?: string[];
  featureFlags?: Record<string, boolean>;
  featureFlagsLoaded: boolean;
}): MenuResolution {
  const normalizedRole = normalizeMenuRole(input.role);
  if (!normalizedRole) {
    return { status: "unresolved", reason: "role" };
  }
  if (!input.featureFlagsLoaded) {
    return { status: "unresolved", reason: "feature-flags" };
  }
  const effectivePermissions =
    input.permissions ?? permissionsForMenuRole(normalizedRole);
  return {
    status: "ready",
    groups: getFilteredMenu(normalizedRole, effectivePermissions, input.featureFlags ?? {}),
  };
}

/**
 * Flatten the canonical grouped menu into the flat { id, label, path }
 * items used by the Menu Manager defaults and the /api/v1/menu fallback.
 * Derived from ALL_MENU_GROUPS so the flat copies can never drift from
 * the live sidebar again.
 */
export function flattenMenuGroups(
  groups: MenuGroupDef[] = ALL_MENU_GROUPS
): { id: string; label: string; path: string }[] {
  return groups.flatMap((group) =>
    group.items
      .filter((item) => !item.path.startsWith("/parent/") && !item.path.startsWith("/super-admin"))
      .map((item) => ({ id: item.id, label: item.name, path: item.path }))
  );
}
