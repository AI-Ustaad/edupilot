// lib/auth/route-access.ts
//
// Item D (Phase B, 11 Dec 2026): a signed-in parent who reached
// /admin/school-setup (via the initialization error page's setup button)
// hung on an endless spinner instead of being denied — the page evaluated
// its permission wrapper only after a loading check that could never
// resolve for a role without settings.view. Route denial for
// non-staff roles is decided here, once, so the protected layout can
// render a clean Access Denied (with a way home and logout) before any
// page-level loading state mounts.

/** Roles that must never render staff/admin surfaces. */
const NON_STAFF_ROLES = new Set(["parent", "student", "guest"]);

/** Path prefixes reserved for staff/admin surfaces. */
const STAFF_ONLY_PREFIXES = ["/admin", "/super-admin", "/teacher", "/settings"];

/**
 * True when `role` must be denied `pathname` outright. Staff roles
 * (admin spellings, principal, teacher, accountant) are never denied
 * here — page/API permission checks still apply to them. Unknown/absent
 * roles are handled by the layout's unresolved-role state, not here.
 */
export function isRouteDeniedForRole(
  role: string | null | undefined,
  pathname: string | null | undefined
): boolean {
  if (!role || !pathname) return false;
  if (!NON_STAFF_ROLES.has(role.trim())) return false;
  return STAFF_ONLY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );
}

/** Landing page for a role — where denial/error states send the user. */
export function roleHomePath(role: string | null | undefined): string {
  switch ((role || "").trim()) {
    case "parent":
      return "/parent/dashboard";
    case "student":
      return "/dashboard";
    default:
      return "/dashboard";
  }
}

/** Roles allowed to open configuration setup from an error state. */
export function canOpenConfigurationSetup(
  role: string | null | undefined
): boolean {
  switch ((role || "").trim()) {
    case "admin":
    case "schoolAdmin":
    case "principal":
    case "superAdmin":
    case "super_admin":
    case "super-admin":
      return true;
    default:
      return false;
  }
}
