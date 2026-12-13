// F3 regression — sidebar menu determinism.
//
// Live verification (9 Dec 2026, production main fee5fbf, tenant
// "Government High School Sahiwal", same sindhu admin user in two
// sessions) found the sidebar rendering different item sets: one session
// showed the full menu, the later session only "Fees & Ledger" and
// "Billing & Subscription" under FINANCE and no Transcripts/ID Cards/LMS
// items at all.
//
// Root causes fixed alongside this test:
//  1. Two opposite silent role defaults for the same unresolved identity:
//     app/(protected)/layout.tsx defaulted an absent role to "teacher"
//     (restricted menu) while services/menu.service.ts defaulted it to
//     "superAdmin" (full menu).
//  2. The feature-flags fetch raced the first render with a silent {}
//     fallback, so flag-gated items showed in a session whose fetch failed
//     and hid in one whose fetch returned explicit `false` flags.
//  3. Three menu definitions that disagreed (lib/config/menu.config.ts,
//     components/SidebarLayout.tsx MENU_GROUPS, and the flat 16-item
//     DEFAULT_CANONICAL_MENU duplicated in app/api/v1/menu/route.ts and
//     the Menu Manager page).
//  4. getFilteredMenu's admin bypass covered only superAdmin spellings +
//     "admin", so canonical admin spellings such as "principal" silently
//     got an empty menu.
//
// Contract pinned here: for a given (role, permissions, featureFlags) every
// menu entry point returns the identical item set, and unresolved inputs
// (role still loading/absent, flags not loaded) yield NO menu instead of
// a guessed one. These tests FAIL on the pre-fix code path (missing
// resolver, superAdmin default in MenuService, empty menu for principal,
// private MENU_GROUPS copy in SidebarLayout).
import fs from "fs";
import path from "path";
import {
  ALL_MENU_GROUPS,
  flattenMenuGroups,
  getFilteredMenu,
  normalizeMenuRole,
  resolveMenuForUser,
} from "@/lib/config/menu.config";
import { MenuService } from "@/services/menu.service";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";

const ROOT = process.cwd();

function itemPaths(groups: { items: { path: string }[] }[]): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.path)).sort();
}

describe("F3 — menu is deterministic for a given user/role/tenant", () => {
  it("normalizes admin role spellings and rejects absent/unknown roles", () => {
    expect(normalizeMenuRole("admin")).toBe("admin");
    expect(normalizeMenuRole("schoolAdmin")).toBe("schoolAdmin");
    expect(normalizeMenuRole("superAdmin")).toBe("superAdmin");
    expect(normalizeMenuRole("super_admin")).toBe("superAdmin");
    expect(normalizeMenuRole("super-admin")).toBe("superAdmin");
    expect(normalizeMenuRole("teacher")).toBe("teacher");
    expect(normalizeMenuRole(undefined)).toBeNull();
    expect(normalizeMenuRole("")).toBeNull();
    expect(normalizeMenuRole("   ")).toBeNull();
    // getSessionUser yields "guest" when neither the users doc nor the
    // token carries a role — "guest" is not a real role and must not
    // silently become a teacher (or superAdmin) menu.
    expect(normalizeMenuRole("guest")).toBeNull();
    expect(normalizeMenuRole("nonsense-role")).toBeNull();
  });

  it("yields NO menu while the role is still loading/absent — never a guessed menu", () => {
    for (const role of [undefined, "", "guest", "nonsense-role"]) {
      const resolved = resolveMenuForUser({
        role: role as any,
        featureFlags: {},
        featureFlagsLoaded: true,
      });
      expect(resolved).toEqual({ status: "unresolved", reason: "role" });
    }
  });

  it("yields NO menu while the feature flags have not loaded yet", () => {
    const resolved = resolveMenuForUser({
      role: "admin",
      featureFlags: {},
      featureFlagsLoaded: false,
    });
    expect(resolved).toEqual({ status: "unresolved", reason: "feature-flags" });
  });

  it("resolves the SAME menu for the same admin once role and flags are known", () => {
    const first = resolveMenuForUser({ role: "admin", featureFlags: {}, featureFlagsLoaded: true });
    const second = resolveMenuForUser({ role: "admin", featureFlags: {}, featureFlagsLoaded: true });
    expect(first.status).toBe("ready");
    expect(second.status).toBe("ready");
    if (first.status === "ready" && second.status === "ready") {
      expect(itemPaths(first.groups)).toEqual(itemPaths(second.groups));
      expect(first.groups.length).toBeGreaterThan(0);
    }
  });

  it("resolves IDENTICAL menus for every tenant-admin spelling (incl. principal)", () => {
    const adminPaths = itemPaths(
      getFilteredMenu("admin", ROLE_PERMISSIONS.admin, {})
    );
    for (const role of ["schoolAdmin", "principal"]) {
      const resolved = resolveMenuForUser({
        role,
        featureFlags: {},
        featureFlagsLoaded: true,
      });
      expect(resolved.status).toBe("ready");
      if (resolved.status === "ready") {
        // Pre-fix: "principal" resolved to an EMPTY menu (no bypass, no
        // permission set) while "admin" saw the full menu.
        expect(itemPaths(resolved.groups)).toEqual(adminPaths);
      }
    }
    // 12 Dec 2026 audit: Super Admin items are platform-only. Tenant
    // admins must NOT see them (middleware redirected them unauthorized);
    // every superAdmin spelling sees exactly the admin menu plus the two
    // /super-admin items.
    expect(adminPaths.some((p) => p.startsWith("/super-admin"))).toBe(false);
    for (const role of ["superAdmin", "super_admin", "super-admin"]) {
      const resolved = resolveMenuForUser({
        role,
        featureFlags: {},
        featureFlagsLoaded: true,
      });
      expect(resolved.status).toBe("ready");
      if (resolved.status === "ready") {
        const paths = itemPaths(resolved.groups);
        expect(paths.filter((p) => !p.startsWith("/super-admin"))).toEqual(adminPaths);
        expect(paths).toContain("/super-admin/analytics");
        expect(paths).toContain("/super-admin/telemetry");
      }
    }
  });

  it("MenuService never renders a full menu for an unresolved role", async () => {
    const service = new MenuService({} as any);
    // Pre-fix: getMenuForUser("") defaulted the role to "superAdmin" and
    // returned the FULL menu, while the layout rendered the teacher menu
    // for the same unresolved identity.
    await expect(service.getMenuForUser("")).resolves.toEqual([]);
    await expect(service.getMenuForUser(undefined as any)).resolves.toEqual([]);
    await expect(service.getMenuForUser("guest")).resolves.toEqual([]);
  });

  it("MenuService and the shared resolver agree for a resolved admin", async () => {
    const service = new MenuService({} as any);
    const viaService = await service.getMenuForUser("admin");
    const viaResolver = resolveMenuForUser({
      role: "admin",
      featureFlags: {},
      featureFlagsLoaded: true,
    });
    expect(viaResolver.status).toBe("ready");
    if (viaResolver.status === "ready") {
      expect(itemPaths(viaService)).toEqual(itemPaths(viaResolver.groups));
    }
  });

  it("flag-gated items differ ONLY by loaded flag values, never by load state", () => {
    // Same permission-filtered role, same permissions: the ONLY difference
    // between the two menus is the loaded flag value.
    const perms = [...ROLE_PERMISSIONS.accountant, "buses.view", "transport.view"];
    const flagged = getFilteredMenu("accountant", perms, { transport: false });
    const unflagged = getFilteredMenu("accountant", perms, {});
    expect(itemPaths(flagged)).not.toContain("/admin/buses");
    expect(itemPaths(flagged)).not.toContain("/admin/transport");
    expect(itemPaths(unflagged)).toContain("/admin/buses");
    expect(itemPaths(unflagged)).toContain("/admin/transport");

    // And while flags are still loading, the resolver yields no menu at
    // all — it never renders the unflagged (all-visible) menu as a
    // stand-in for flags that have not resolved yet.
    const loading = resolveMenuForUser({
      role: "accountant",
      featureFlags: {},
      featureFlagsLoaded: false,
    });
    expect(loading).toEqual({ status: "unresolved", reason: "feature-flags" });
  });

  it("role filtering still applies — a teacher does not see the admin menu", () => {
    const admin = resolveMenuForUser({ role: "admin", featureFlags: {}, featureFlagsLoaded: true });
    const teacher = resolveMenuForUser({ role: "teacher", featureFlags: {}, featureFlagsLoaded: true });
    expect(admin.status).toBe("ready");
    expect(teacher.status).toBe("ready");
    if (admin.status === "ready" && teacher.status === "ready") {
      expect(itemPaths(teacher.groups)).not.toEqual(itemPaths(admin.groups));
      expect(itemPaths(teacher.groups)).not.toContain("/fees");
      expect(itemPaths(teacher.groups)).not.toContain("/settings/billing");
      expect(itemPaths(admin.groups)).toContain("/fees");
      expect(itemPaths(admin.groups)).toContain("/settings/billing");
    }
  });
});

describe("F3 — one menu definition, one filtering rule", () => {
  it("SidebarLayout keeps no private menu copy; it renders the canonical config", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/SidebarLayout.tsx"), "utf8");
    // Pre-fix: a ~185-line private `const MENU_GROUPS = [...]` that
    // disagreed with the live sidebar (different Finance labels, extra
    // "Transcripts & ID Cards", different grouping/permissions).
    expect(src).not.toContain("const MENU_GROUPS");
    expect(src).toContain("getFilteredMenu");
    expect(src).toContain("lib/config/menu.config");
    expect(src).not.toContain('role || "teacher"');
  });

  it("the protected layout and the menu service resolve through the shared resolver", () => {
    const layout = fs.readFileSync(path.join(ROOT, "app/(protected)/layout.tsx"), "utf8");
    expect(layout).toContain("resolveMenuForUser");
    expect(layout).not.toContain('role || "teacher"');
    expect(layout).not.toContain("getFilteredMenu(role");

    const service = fs.readFileSync(path.join(ROOT, "services/menu.service.ts"), "utf8");
    expect(service).toContain("resolveMenuForUser");
    expect(service).not.toContain('role || "superAdmin"');
  });

  it("the /api/v1/menu fallback and the Menu Manager defaults derive from the canonical menu", () => {
    const route = fs.readFileSync(path.join(ROOT, "app/api/v1/menu/route.ts"), "utf8");
    expect(route).toContain("flattenMenuGroups");
    expect(route).not.toContain('label: "Classes & Academics"');

    const manager = fs.readFileSync(
      path.join(ROOT, "app/(protected)/admin/menu-manager/page.tsx"),
      "utf8"
    );
    expect(manager).toContain("flattenMenuGroups");
    expect(manager).not.toContain('label: "Classes & Academics"');
  });

  it("the flattened canonical menu still covers every legacy default item", () => {
    const flat = flattenMenuGroups(ALL_MENU_GROUPS);
    const paths = flat.map((i) => i.path);
    const legacyDefaults = [
      "/dashboard",
      "/students",
      "/staff",
      "/payroll",
      "/classes",
      "/attendance",
      "/exams",
      "/marks",
      "/result",
      "/fees",
      "/timetable",
      "/ai-chatbot",
      "/admin/parents",
      "/admin/school-setup",
      "/admin/audit",
      "/settings/general",
    ];
    for (const p of legacyDefaults) {
      expect(paths).toContain(p);
    }
    // One definition: flattening the canonical groups yields exactly the
    // canonical items, in order — no second copy to drift.
    // Audit13: school menu excludes parent-portal/super-admin links.
    expect(flat.length).toBe(
      ALL_MENU_GROUPS.reduce((n, g) => n + g.items.filter((i) => !i.path.startsWith("/parent/") && !i.path.startsWith("/super-admin")).length, 0)
    );
    expect(flat.some((i) => i.path.startsWith("/parent/") || i.path.startsWith("/super-admin"))).toBe(false);
  });

  it("F5 — the flattened canonical menu links the Transcripts & Certificates page", () => {
    // Live verification (9 Dec 2026) found no certificates/ID-cards module
    // reachable in navigation: the page existed with GPA, certificate and
    // ID-card downloads, but the canonical menu (the only menu after F3)
    // had no /transcripts entry. Pre-fix this path is absent.
    const flat = flattenMenuGroups(ALL_MENU_GROUPS);
    const entry = flat.find((i) => i.path === "/transcripts");
    expect(entry).toBeDefined();
    expect(entry!.id).toBe("transcripts");

    const group = ALL_MENU_GROUPS.find((g) =>
      g.items.some((i) => i.path === "/transcripts")
    )!;
    expect(group.items.find((i) => i.path === "/transcripts")!.requiredPermission).toBe(
      "transcripts.view"
    );

    // Admin resolves the page in the menu; a role without
    // transcripts.view (e.g. accountant) does not.
    const admin = resolveMenuForUser({
      role: "admin",
      featureFlags: {},
      featureFlagsLoaded: true,
    });
    expect(admin.status).toBe("ready");
    if (admin.status === "ready") {
      expect(itemPaths(admin.groups)).toContain("/transcripts");
    }
    const accountant = resolveMenuForUser({
      role: "accountant",
      permissions: ROLE_PERMISSIONS.accountant,
      featureFlags: {},
      featureFlagsLoaded: true,
    });
    expect(accountant.status).toBe("ready");
    if (accountant.status === "ready") {
      expect(itemPaths(accountant.groups)).not.toContain("/transcripts");
    }
  });

  it("F6 — the flattened canonical menu links the Email Alerts admin page", () => {
    // Live verification (9 Dec 2026, production main fee5fbf, tenant
    // "Government High School Sahiwal") found no email-alert settings UI
    // anywhere (Settings, School Setup, Feature Flags, bell panel,
    // Addons): the Email Alerts page existed — delivery log + test action
    // for parent email alerts (Top 10 #2) — but the canonical menu (the
    // only menu after F3) had no /admin/alerts entry, so the page was
    // reachable only by typing the URL. Pre-fix this path is absent.
    const flat = flattenMenuGroups(ALL_MENU_GROUPS);
    const entry = flat.find((i) => i.path === "/admin/alerts");
    expect(entry).toBeDefined();
    expect(entry!.id).toBe("email-alerts");

    const group = ALL_MENU_GROUPS.find((g) =>
      g.items.some((i) => i.path === "/admin/alerts")
    )!;
    expect(group.items.find((i) => i.path === "/admin/alerts")!.requiredPermission).toBe(
      "alerts.view"
    );

    // Admin resolves the page in the menu; a role without
    // alerts.view (e.g. accountant) does not.
    const admin = resolveMenuForUser({
      role: "admin",
      featureFlags: {},
      featureFlagsLoaded: true,
    });
    expect(admin.status).toBe("ready");
    if (admin.status === "ready") {
      expect(itemPaths(admin.groups)).toContain("/admin/alerts");
    }
    const accountant = resolveMenuForUser({
      role: "accountant",
      permissions: ROLE_PERMISSIONS.accountant,
      featureFlags: {},
      featureFlagsLoaded: true,
    });
    expect(accountant.status).toBe("ready");
    if (accountant.status === "ready") {
      expect(itemPaths(accountant.groups)).not.toContain("/admin/alerts");
    }
  });
});

describe("10 Dec 2026 re-audit #13 — Online Payments reachable + permitted for admin", () => {
  it("menu contains /admin/payments under Finance with the payments.view gate", () => {
    const finance = ALL_MENU_GROUPS.find((g) => g.key === "finance");
    expect(finance).toBeDefined();
    const item = finance!.items.find((i) => i.path === "/admin/payments");
    expect(item).toBeDefined();
    expect(item!.requiredPermission).toBe("payments.view");
  });

  it("admin holds the payments.* permissions the page and its APIs gate on", () => {
    for (const perm of ["payments.view", "payments.manage"]) {
      expect(ROLE_PERMISSIONS.admin).toContain(perm);
    }
  });

  it("the admin filtered menu includes /admin/payments", () => {
    const menu = getFilteredMenu("admin", ROLE_PERMISSIONS.admin, {});
    const paths = menu.flatMap((g: any) => g.items.map((i: any) => i.path));
    expect(paths).toContain("/admin/payments");
  });

});

describe("Top 10 #10 — Report Builder reachable + permitted for admin", () => {
  it("menu contains /admin/reports with the reports.view gate", () => {
    const item = ALL_MENU_GROUPS.flatMap((g) => g.items).find(
      (i) => i.path === "/admin/reports"
    );
    expect(item).toBeDefined();
    expect(item!.requiredPermission).toBe("reports.view");
  });

  it("admin holds the reports.* permissions the page and its APIs gate on", () => {
    for (const perm of ["reports.view", "reports.create"]) {
      expect(ROLE_PERMISSIONS.admin).toContain(perm);
    }
  });

  it("the admin filtered menu includes /admin/reports", () => {
    const menu = getFilteredMenu("admin", ROLE_PERMISSIONS.admin, {});
    const paths = menu.flatMap((g: any) => g.items.map((i: any) => i.path));
    expect(paths).toContain("/admin/reports");
  });
});
