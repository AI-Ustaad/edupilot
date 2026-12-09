// N19 + M2 — route/page wiring assertions (source-assertion style, per the
// architecture-compliance precedent). These fail on unfixed code because the
// teacher page, the redirect page and the Dashboard section do not exist there.
import { existsSync, readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();
const TEACHER_PAGE = join(ROOT, "app/(protected)/teacher/report-comments/page.tsx");
const REDIRECT_PAGE = join(ROOT, "app/(protected)/report-comments/page.tsx");
const DASHBOARD_PAGE = join(ROOT, "app/(protected)/dashboard/page.tsx");
const SIDEBAR = join(ROOT, "components/SidebarLayout.tsx");
const MENU_CONFIG = join(ROOT, "lib/config/menu.config.ts");

describe("N19 — Report Comments page exists and is wired", () => {
  it("the teacher page exists and lists students with their saved comments", () => {
    expect(existsSync(TEACHER_PAGE)).toBe(true);
    const src = readFileSync(TEACHER_PAGE, "utf8");
    expect(src).toContain("useStudents");
    expect(src).toContain("Report Comments");
    expect(src).toContain("comments");
    expect(src).toContain("sortCommentsNewestFirst");
  });

  it("the teacher page saves a remark through the existing comment endpoint", () => {
    const src = readFileSync(TEACHER_PAGE, "utf8");
    expect(src).toContain("apiClient.put");
    expect(src).toContain("/comment");
    expect(src).toContain("students.update");
  });

  it("/report-comments exists and redirects to the teacher page", () => {
    expect(existsSync(REDIRECT_PAGE)).toBe(true);
    const src = readFileSync(REDIRECT_PAGE, "utf8");
    expect(src).toContain('redirect("/teacher/report-comments")');
  });

  it("the sidebar and menu config link to the teacher page (zero-404 guard)", () => {
    // F3: the sidebar no longer keeps a private menu copy — it renders the
    // canonical menu config through the shared filter rule, so the link
    // lives in the config (asserted below) and the sidebar is asserted to
    // consume that config rather than its own list of paths.
    expect(readFileSync(SIDEBAR, "utf8")).toContain("getFilteredMenu");
    expect(readFileSync(SIDEBAR, "utf8")).toContain("lib/config/menu.config");
    expect(readFileSync(SIDEBAR, "utf8")).not.toContain("const MENU_GROUPS");
    expect(readFileSync(MENU_CONFIG, "utf8")).toContain("/teacher/report-comments");
  });
});

describe("M2 — Dashboard has a Recent Activity feed", () => {
  it("the Dashboard renders a Recent Activity section fed by the audit log", () => {
    const src = readFileSync(DASHBOARD_PAGE, "utf8");
    expect(src).toContain("Recent Activity");
    expect(src).toContain("useAuditLogs");
    expect(src).toContain("formatAuditAction");
    expect(src).toContain("formatActivityTime");
  });

  it("the Dashboard degrades gracefully when there is no activity", () => {
    const src = readFileSync(DASHBOARD_PAGE, "utf8");
    expect(src).toContain("No recent activity yet.");
    // Users without audit.view must not see a misleading empty feed.
    expect(src).toContain("auditError");
  });
});
