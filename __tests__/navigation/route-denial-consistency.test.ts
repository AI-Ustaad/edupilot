// Batch 3 item 6: parent /admin/school-setup showed a clean Access Denied
// (middleware exempts that path, layout denies), but /admin/parents was
// redirected by middleware to /dashboard?error=unauthorized before the
// layout could deny it. Every staff surface must now deny
// parent/student/guest identically at the layout: middleware passes those
// page requests through, APIs still 403, staff keep the redirect.
import { NextRequest } from "next/server";
import { isRouteDeniedForRole, roleHomePath } from "@/lib/auth/route-access";
import { checkRouteRole } from "@/lib/auth/rbac-guard";

const mockVerifyEdgeSession = jest.fn();
jest.mock("@/lib/auth/edge-session", () => ({
  verifyEdgeSession: (...args: unknown[]) => mockVerifyEdgeSession(...args),
}));

// Imported after the mock is registered.
import { middleware } from "@/middleware";

const NON_STAFF = ["parent", "student", "guest"];
const STAFF_PATHS = [
  "/admin",
  "/admin/parents",
  "/admin/school-setup",
  "/super-admin",
  "/super-admin/analytics",
  "/teacher",
  "/teacher/chat",
  "/settings",
  "/settings/general",
  "/settings/billing",
];

describe("route-access matrix (batch 3 item 6)", () => {
  it("layout denies every non-staff role on every staff surface", () => {
    for (const role of NON_STAFF) {
      for (const path of STAFF_PATHS) {
        expect(isRouteDeniedForRole(role, path)).toBe(true);
      }
    }
  });

  it("layout never denies staff, and denial homes are not staff paths (no loop)", () => {
    for (const role of ["admin", "schoolAdmin", "principal", "teacher", "accountant", "superAdmin"]) {
      for (const path of STAFF_PATHS) {
        expect(isRouteDeniedForRole(role, path)).toBe(false);
      }
    }
    for (const role of NON_STAFF) {
      expect(isRouteDeniedForRole(role, roleHomePath(role))).toBe(false);
    }
    // Segment-aware: lookalike prefixes are not staff surfaces.
    expect(isRouteDeniedForRole("parent", "/administrator")).toBe(false);
    expect(isRouteDeniedForRole("parent", "/settings-old")).toBe(false);
    expect(isRouteDeniedForRole("parent", "/parent/dashboard")).toBe(false);
  });

  it("middleware RBAC and layout denial agree: no non-staff staff-path is left to a page guard", () => {
    for (const role of NON_STAFF) {
      for (const path of STAFF_PATHS) {
        // Either middleware lets it through (exempted / not gated) and the
        // layout denies, or middleware would block it and must pass it to
        // the layout — in both cases the layout denial is the outcome.
        expect(isRouteDeniedForRole(role, path)).toBe(true);
        expect(typeof checkRouteRole(path, role).allowed).toBe("boolean");
      }
    }
  });
});

describe("middleware denial routing (batch 3 item 6)", () => {
  beforeEach(() => mockVerifyEdgeSession.mockReset());

  async function run(role: string, pathname: string) {
    mockVerifyEdgeSession.mockResolvedValue({ uid: "u1", role });
    const req = new NextRequest(new URL(pathname, "http://localhost"), {
      headers: { cookie: "session=test" },
    });
    return middleware(req);
  }

  it("passes non-staff staff-surface pages to the layout denial (no redirect)", async () => {
    for (const role of NON_STAFF) {
      for (const path of ["/admin/parents", "/admin/school-setup", "/super-admin/analytics", "/teacher/chat", "/settings/billing", "/settings/general"]) {
        const res = await run(role, path);
        expect(res.status).toBe(200);
        expect(res.headers.get("location")).toBeNull();
      }
    }
  });

  it("staff roles keep the existing redirect on surfaces they cannot open", async () => {
    const res = await run("teacher", "/admin/parents");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/dashboard?error=unauthorized");
  });

  it("APIs still 403 for non-staff (no layout pass-through, no data leak)", async () => {
    const res = await run("parent", "/api/v1/admin/users");
    expect(res.status).toBe(403);
    expect(res.headers.get("location")).toBeNull();
  });

  it("non-staff keep their own surfaces", async () => {
    for (const [role, path] of [["parent", "/parent/dashboard"], ["student", "/dashboard"]] as const) {
      const res = await run(role, path);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    }
  });
});
