// Batch 3 item 8: the student menu was permission-based and leaked staff
// surfaces (students.view -> Students / Student 360 / Teacher Report
// Comments; ai.view -> Principal Copilot / AI Exam Generator / AI
// Timetable). There are no dedicated /student/* pages, so students are
// hard-scoped to the existing student-appropriate entries, analogously to
// the parent /parent/* scope, without touching teacher/admin/parent menus.
import {
  resolveMenuForUser,
  STUDENT_MENU_PATHS,
} from "@/lib/config/menu.config";
import { isRouteDeniedForRole } from "@/lib/auth/route-access";

function pathsFor(role: string, featureFlags: Record<string, boolean> = {}): string[] {
  const resolved = resolveMenuForUser({
    role,
    featureFlags,
    featureFlagsLoaded: true,
  });
  expect(resolved.status).toBe("ready");
  if (resolved.status !== "ready") return [];
  return resolved.groups.flatMap((g) => g.items.map((i) => i.path));
}

describe("student menu scoping (batch 3 item 8)", () => {
  it("student sees exactly the student-appropriate entries", () => {
    expect([...pathsFor("student")].sort()).toEqual([...STUDENT_MENU_PATHS].sort());
  });

  it("student menu excludes the leaked staff/admin/parent entries", () => {
    const paths = pathsFor("student");
    for (const p of [
      "/students",
      "/student-profile",
      "/teacher/report-comments",
      "/teacher/chat",
      "/ai/principal-copilot",
      "/ai-exam-questions",
      "/ai-timetable",
      "/ai/report-comments",
      "/ai/smart-book-center",
      "/admin/health",
      "/admin/parents",
      "/fees",
      "/attendance",
      "/parent/dashboard",
    ]) {
      expect(paths).not.toContain(p);
    }
    expect(paths.some((p) => p.startsWith("/admin/") || p.startsWith("/teacher/") || p.startsWith("/parent/") || p.startsWith("/settings"))).toBe(false);
  });

  it("feature flags still apply within the student scope", () => {
    expect(pathsFor("student", { aiAssistant: false })).not.toContain("/ai-chatbot");
    expect(pathsFor("student", { aiAssistant: false })).toContain("/dashboard");
  });

  it("teacher/admin/parent menus are unchanged by the student scope", () => {
    expect(pathsFor("teacher")).toContain("/teacher/chat");
    expect(pathsFor("teacher")).toContain("/students");
    expect(pathsFor("admin")).toContain("/admin/parents");
    expect(pathsFor("admin")).toContain("/ai/principal-copilot");
    const parentPaths = pathsFor("parent");
    expect(parentPaths.length).toBeGreaterThan(0);
    expect(parentPaths.every((p) => p.startsWith("/parent/"))).toBe(true);
  });

  it("route denial parity: student denied staff surfaces, allowed own entries", () => {
    for (const p of ["/admin/parents", "/super-admin/analytics", "/teacher/chat", "/settings/general"]) {
      expect(isRouteDeniedForRole("student", p)).toBe(true);
    }
    for (const p of STUDENT_MENU_PATHS) {
      expect(isRouteDeniedForRole("student", p)).toBe(false);
    }
  });
});
