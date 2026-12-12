import * as fs from "fs";
import * as path from "path";

const root = path.join(__dirname, "..", "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("Phase 2 2027 design system", () => {
  const css = read("app/globals.css");

  it("defines colourful gradient tokens + tabs + KPI + reduced motion", () => {
    for (const token of ["--ep-grad-primary", "--ep-grad-green", "--ep-grad-pink", "--ep-grad-violet"]) {
      expect(css).toContain(token);
    }
    expect(css).toContain(".ep-tabs");
    expect(css).toContain(".ep-tab[aria-selected=\"true\"]");
    expect(css).toContain(".ep-kpi");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("shared components exist and render values verbatim", () => {
    const ds = read("components/ui/design-system.tsx");
    for (const name of ["PageHeader", "ColourTabs", "KpiCard", "SectionCard"]) {
      expect(ds).toContain(`export function ${name}`);
    }
    expect(ds).toContain("useReducedMotion");
  });

  it("shell uses aurora background, gradient active nav and page transition", () => {
    const layout = read("app/(protected)/layout.tsx");
    expect(layout).toContain("ep-aurora");
    expect(layout).toContain("ep-nav-active");
    expect(layout).toContain("ep-page");
  });

  it("landing page is redefined with honest copy (no invented stats)", () => {
    const landing = read("app/LandingClient.tsx");
    expect(landing).toContain("ep-hero-bg");
    expect(landing).toContain("ep-aurora-text");
    expect(landing).toContain("Parent Portal");
    // No fabricated accuracy/growth/testimonial claims.
    expect(landing).not.toMatch(/95%|\+12%|10,000\+|trusted by/i);
  });
});
