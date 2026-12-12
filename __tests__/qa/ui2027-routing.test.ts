// UI 2027 live defects, batch A — routing regressions:
//  1. Logged-out "/" bounced to /login because the apiClient 401
//     interceptor redirected on ANY 401, including the AuthProvider
//     /auth/me session probe on the landing page. Public pages and
//     the probe itself must never redirect; a genuine expired
//     session on a protected page still must.
//  2. Signed-in visitors on "/" go to their role home (mirroring
//     login resolveDestination + parent layout); logged-out stay.
//  3. Source guards for the syllabus filter stability, parents
//     count skeleton, and login aurora styling fixes.
import { readFileSync } from "fs";
import { join } from "path";
import {
  PUBLIC_PAGE_PATHS,
  isPublicPagePath,
  shouldRedirectToLogin,
  resolveAuthenticatedHome,
} from "@/lib/api/client";

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

describe("shouldRedirectToLogin — public pages never bounce", () => {
  it.each(["/", "/login", "/signup", "/admissions", "/onboarding", "/callback", "/demo"])(
    "no redirect from %s, whatever request 401'd",
    (pathname) => {
      expect(shouldRedirectToLogin(pathname, "/auth/me")).toBe(false);
      expect(shouldRedirectToLogin(pathname, "/students")).toBe(false);
      expect(shouldRedirectToLogin(pathname, undefined)).toBe(false);
    },
  );

  it("no redirect from sub-paths of public pages", () => {
    expect(shouldRedirectToLogin("/onboarding/setup", "/settings")).toBe(false);
    expect(shouldRedirectToLogin("/admissions/apply", "/auth/me")).toBe(false);
  });

  it("lookalike prefixes are not public", () => {
    expect(isPublicPagePath("/login-history")).toBe(false);
    expect(isPublicPagePath("/demonstration")).toBe(false);
    expect(shouldRedirectToLogin("/login-history", "/students")).toBe(true);
  });
});

describe("shouldRedirectToLogin — the /auth/me probe never bounces", () => {
  it.each([
    "/auth/me",
    "/api/v1/auth/me",
    "/auth/me?probe=1",
    "https://edupilot-u2ug.vercel.app/api/v1/auth/me",
  ])("no redirect for probe request %s even on protected pages", (url) => {
    expect(shouldRedirectToLogin("/dashboard", url)).toBe(false);
    expect(shouldRedirectToLogin("/admin/parents", url)).toBe(false);
  });
});

describe("shouldRedirectToLogin — expired session on protected pages", () => {
  it("redirects on a genuine 401 from a data request", () => {
    expect(shouldRedirectToLogin("/dashboard", "/students")).toBe(true);
    expect(shouldRedirectToLogin("/admin/parents", "/parents")).toBe(true);
    expect(shouldRedirectToLogin("/syllabus", "/syllabus?classGrade=Class%201")).toBe(true);
    expect(shouldRedirectToLogin("/dashboard", undefined)).toBe(true);
    expect(shouldRedirectToLogin("/dashboard", null)).toBe(true);
  });

  it("never redirects without a pathname (SSR / unknown)", () => {
    expect(shouldRedirectToLogin(null, "/students")).toBe(false);
    expect(shouldRedirectToLogin(undefined, "/students")).toBe(false);
    expect(shouldRedirectToLogin("", "/students")).toBe(false);
  });
});

describe("PUBLIC_PAGE_PATHS matches middleware PUBLIC_PATHS", () => {
  it("contains every page path middleware treats as public, plus /demo", () => {
    const middleware = read("middleware.ts");
    const block = middleware.match(/const PUBLIC_PATHS = \[([\s\S]*?)\];/);
    expect(block).not.toBeNull();
    const middlewarePaths = Array.from(block![1].matchAll(/"([^"]+)"/g)).map((m) => m[1]);
    const middlewarePages = middlewarePaths.filter((p) => !p.startsWith("/api/"));
    expect(middlewarePages.length).toBeGreaterThan(0);
    for (const page of middlewarePages) {
      expect(PUBLIC_PAGE_PATHS).toContain(page);
    }
    // /demo is a public page route the client must not bounce from;
    // middleware does not list it yet (flagged for the middleware owner).
    expect([...PUBLIC_PAGE_PATHS].sort()).toEqual(
      [...middlewarePages, "/demo"].sort(),
    );
  });
});

describe("resolveAuthenticatedHome — landing role routing", () => {
  it("logged-out stays on the landing page", () => {
    expect(resolveAuthenticatedHome(null)).toBeNull();
    expect(resolveAuthenticatedHome(undefined)).toBeNull();
  });

  it("parent goes to the parent dashboard, student/staff to /dashboard", () => {
    expect(resolveAuthenticatedHome({ role: "parent", tenantId: "t1" })).toBe("/parent/dashboard");
    expect(resolveAuthenticatedHome({ role: "student", tenantId: "t1" })).toBe("/dashboard");
    expect(resolveAuthenticatedHome({ role: "admin", tenantId: "t1" })).toBe("/dashboard");
    expect(resolveAuthenticatedHome({ role: "teacher", tenantId: "t1" })).toBe("/dashboard");
  });

  it("guest / no tenant / onboarding pending goes to /onboarding (login parity)", () => {
    expect(resolveAuthenticatedHome({ role: "guest", tenantId: "t1" })).toBe("/onboarding");
    expect(resolveAuthenticatedHome({ role: "admin", tenantId: "" })).toBe("/onboarding");
    expect(resolveAuthenticatedHome({ role: "admin", tenantId: null })).toBe("/onboarding");
    expect(
      resolveAuthenticatedHome({ role: "parent", tenantId: "t1", onboardingRequired: true }),
    ).toBe("/onboarding");
  });
});

describe("source guards — batch A wiring", () => {
  it("apiClient interceptor uses shouldRedirectToLogin with the request url", () => {
    const client = read("lib/api/client.ts");
    expect(client).toContain("shouldRedirectToLogin(window.location.pathname, error.config?.url)");
    expect(client).not.toContain("pathname.includes('/login')");
  });

  it("LandingClient redirects only signed-in users, via resolveAuthenticatedHome", () => {
    const landing = read("app/LandingClient.tsx");
    expect(landing).toContain("useAuth()");
    expect(landing).toContain("resolveAuthenticatedHome(user)");
    expect(landing).toContain("if (authLoading) return;");
  });

  it("syllabus filters initialise from and persist to the URL, both selects always rendered", () => {
    const syllabus = read("app/(protected)/syllabus/page.tsx");
    expect(syllabus).toContain('searchParams.get("class")');
    expect(syllabus).toContain('searchParams.get("subject")');
    expect(syllabus).toContain("router.replace(");
    expect(syllabus).toContain("{ scroll: false }");
    expect(syllabus).toContain("All Classes");
    expect(syllabus).toContain("All Subjects");
    expect(syllabus).toContain("disabled={filtersLoading}");
    expect(syllabus).toContain("No syllabus materials found.");
  });

  it("parents counts show a skeleton while loading, never a 0 flash", () => {
    const parents = read("app/(protected)/admin/parents/page.tsx");
    expect(parents).toContain("loading={parentsLoading} value={parentsList.length}");
    expect(parents).toContain("loading={parentsLoading} value={portalAccountsCount}");
    expect(parents).toContain("loading={parentsLoading} value={guardianRecordsCount}");
    expect(parents).toContain("animate-pulse motion-reduce:animate-none");
    // Final labels unchanged.
    expect(parents).toContain("Total Contacts");
    expect(parents).toContain("Portal Accounts");
    expect(parents).toContain("Student Guardians");
  });

  it("login uses the landing aurora background and glass card, labels unchanged", () => {
    const login = read("app/login/page.tsx");
    expect(login).toContain("ep-hero-bg");
    expect(login).toContain("backdrop-blur-xl");
    expect(login).toContain("EduPilot SaaS Login");
    expect(login).toContain("Sign in with your email or social identity");
    expect(login).toContain("text-slate-700");
    expect(login).not.toContain("text-slate-400");
  });
});
