// Batch 3 item 3 — /parent/profile must be reachable from the parent
// menu, and must not leak into staff menus (allowedRoles parent-only,
// same scoping as the other /parent/* entries).
import { resolveMenuForUser } from "@/lib/config/menu.config";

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

describe("parent profile menu entry (batch 3 item 3)", () => {
  it("parent menu includes /parent/profile", () => {
    expect(pathsFor("parent")).toContain("/parent/profile");
  });

  it.each(["admin", "teacher", "student"])(
    "%s menu does not include /parent/profile",
    (role) => {
      expect(pathsFor(role)).not.toContain("/parent/profile");
    }
  );
});
