import { readFileSync } from "fs";
import { join } from "path";

// Item 3 (live check): the Security Center Active Session line rendered
// "Unknown location • <real IP>" — a placeholder location slot in front
// of a real address. The app has no geo-IP lookup and must not call an
// external one for this, so the line shows the IP (plus email and role)
// with no location slot at all.
describe("Item 3 — Security Center session label", () => {
  const pageSource = readFileSync(
    join(process.cwd(), "app/(protected)/admin/security/page.tsx"),
    "utf-8"
  );

  it("shows no placeholder location", () => {
    expect(pageSource).not.toContain("Unknown location");
    expect(pageSource).not.toContain("session.location");
    expect(pageSource).not.toMatch(/location:\s*"/);
  });

  it("shows the real session IP, email and role", () => {
    expect(pageSource).toContain("IP: {session.ip}");
    expect(pageSource).toContain("session.email");
    expect(pageSource).toContain("Role: ${session.role}");
    expect(pageSource).toContain("role: user?.role");
    // The IP still comes from the server-side session endpoint.
    expect(pageSource).toContain('fetch("/api/v1/auth/session"');
  });

  it("uses no external geo-IP service", () => {
    expect(pageSource).not.toMatch(/ipapi|ip-api|ipinfo|geoip|maxmind/i);
  });

  it("keeps the 2FA policy control", () => {
    expect(pageSource).toContain("Enforce Two-Factor Authentication (2FA)");
    expect(pageSource).toContain("twoFactorEnforced");
  });
});
