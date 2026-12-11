// Item D (Phase B, 11 Dec 2026): the parent menu exposed teacher/admin
// sections (Health Records, Teacher Chat, Class Health, AI Assistant —
// matched via the parent role's health.view/chat.send) and had no
// fees/attendance/results/homework/timetable entries. Parents must see
// only /parent/* features; staff menus must not gain parent pages.
import { resolveMenuForUser } from "@/lib/config/menu.config";
import {
  isRouteDeniedForRole,
  roleHomePath,
  canOpenConfigurationSetup,
} from "@/lib/auth/route-access";

function pathsFor(role: string): string[] {
  const resolved = resolveMenuForUser({
    role,
    featureFlags: {},
    featureFlagsLoaded: true,
  });
  expect(resolved.status).toBe("ready");
  if (resolved.status !== "ready") return [];
  return resolved.groups.flatMap((g) => g.items.map((i) => i.path));
}

describe("parent menu scoping (Item D)", () => {
  it("parent sees only /parent/* navigation", () => {
    const paths = pathsFor("parent");
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p.startsWith("/parent/")).toBe(true);
    }
  });

  it("parent menu includes the core parent features", () => {
    const paths = pathsFor("parent");
    for (const p of [
      "/parent/dashboard",
      "/parent/attendance",
      "/parent/fees",
      "/parent/results",
      "/parent/homework",
      "/parent/timetable",
      "/parent/chat",
      "/parent/health",
    ]) {
      expect(paths).toContain(p);
    }
  });

  it("parent menu excludes the leaked teacher/admin entries", () => {
    const paths = pathsFor("parent");
    for (const p of ["/admin/health", "/teacher/chat", "/teacher/health", "/ai-chatbot", "/admin/parents"]) {
      expect(paths).not.toContain(p);
    }
  });

  it("teacher keeps teacher tools and gains no parent pages", () => {
    const paths = pathsFor("teacher");
    expect(paths).toContain("/teacher/chat");
    expect(paths.some((p) => p.startsWith("/parent/"))).toBe(false);
  });

  it("admin keeps Parents Directory and gains no parent pages", () => {
    const paths = pathsFor("admin");
    expect(paths).toContain("/admin/parents");
    expect(paths.some((p) => p.startsWith("/parent/"))).toBe(false);
  });
});

describe("admin-route denial for parents (Item D)", () => {
  it("denies parent/student/guest on staff surfaces", () => {
    for (const role of ["parent", "student", "guest"]) {
      expect(isRouteDeniedForRole(role, "/admin/school-setup")).toBe(true);
      expect(isRouteDeniedForRole(role, "/admin/parents")).toBe(true);
      expect(isRouteDeniedForRole(role, "/teacher/chat")).toBe(true);
      expect(isRouteDeniedForRole(role, "/settings/general")).toBe(true);
      expect(isRouteDeniedForRole(role, "/super-admin/analytics")).toBe(true);
    }
  });

  it("allows parents on parent surfaces and staff everywhere", () => {
    expect(isRouteDeniedForRole("parent", "/parent/dashboard")).toBe(false);
    expect(isRouteDeniedForRole("parent", "/parent/chat")).toBe(false);
    expect(isRouteDeniedForRole("admin", "/admin/school-setup")).toBe(false);
    expect(isRouteDeniedForRole("teacher", "/teacher/chat")).toBe(false);
    expect(isRouteDeniedForRole("teacher", "/admin/health")).toBe(false);
    // Prefix matching is segment-aware: /administrator is not /admin.
    expect(isRouteDeniedForRole("parent", "/administrator")).toBe(false);
  });

  it("error-state actions are role-correct", () => {
    expect(roleHomePath("parent")).toBe("/parent/dashboard");
    expect(canOpenConfigurationSetup("parent")).toBe(false);
    expect(canOpenConfigurationSetup("teacher")).toBe(false);
    expect(canOpenConfigurationSetup("admin")).toBe(true);
    expect(canOpenConfigurationSetup("super-admin")).toBe(true);
  });
});
