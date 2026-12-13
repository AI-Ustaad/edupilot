// PR #126 live-verify residuals — spec acceptance:
// 1. Given completion 10/16 (63%), every completion text derives from that
//    calc: no hardcoded "(100% complete)" / "All 16 ... 100% configured".
// 2. Given 1 portal parent linked to student A + guardians for 48 other
//    students with one sibling pair, directory count = 48 and the
//    Configuration Dashboard parents count uses the same builder = 48.
// 3. Given a Google sign-in (provider google.com) through /auth/login
//    processLogin, an auth.sign_in audit entry is written with the
//    profile tenant (not token claims), and audit search finds it by
//    action and by email.
import { readFileSync } from "fs";
import { join } from "path";
import { buildParentDirectory } from "@/lib/parents/directory";
import { AuthService } from "@/services/auth.service";
import { matchesAuditSearch } from "@/services/AuditService";

jest.mock("@/lib/firebase-admin", () => ({ adminDb: {}, dbTimestamp: "ts" }));

describe("residual 1: configuration completion text", () => {
  const page = readFileSync(
    join(__dirname, "..", "..", "app", "(protected)", "admin", "configuration-dashboard", "page.tsx"),
    "utf8"
  );
  it("has no hardcoded 100% completion claims", () => {
    expect(page).not.toContain("(100% complete)");
    expect(page).not.toContain("All 16 core");
    expect(page).not.toContain("100% configured for this school");
    expect(page).toContain("{completion.percentage}% complete");
    expect(page).toContain("{completion.completed} of {completion.total}");
  });
  it("module status derives from completion.missing, counts are real", () => {
    expect(page).toContain("completion.missing.includes(item.label)");
    expect(page).not.toContain('count: 1, outOfScope: false },\n            { label: "Houses"');
    expect(page).toContain("configuredParents");
  });
});

describe("residual 1b: parents count = directory definition", () => {
  it("portal-linked student guardian not double-counted; siblings merge", () => {
    const students = [
      { id: "a", fullName: "Ahmed", guardianName: "Guardian A", guardianPhone: "03000000001" },
      { id: "b", fullName: "B1", guardianName: "Sibling Parent", guardianPhone: "03000000002" },
      { id: "c", fullName: "C1", guardianName: "Sibling Parent", guardianPhone: "03000000099" },
      ...Array.from({ length: 46 }, (_, i) => ({
        id: `s${i}`, fullName: `S${i}`,
        guardianName: `Guardian ${i}`, guardianPhone: `030000001${String(i).padStart(2, "0")}`,
      })),
    ];
    const registered = [{
      id: "p1", personal: { fullName: "TEST Parent", email: "t@example.com", phone: "03000000000" },
      relationships: { studentIds: ["a"] },
    }];
    // 49 students, 1 portal + 47 guardian rows (sibling pair merged) = 48.
    expect(buildParentDirectory(registered as any, students as any)).toHaveLength(48);
  });
});

describe("residual 2: Google sign-in audit", () => {
  it("processLogin writes auth.sign_in with profile tenant + provider", async () => {
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new AuthService(
      { verifyIdToken: jest.fn().mockResolvedValue({
          uid: "uid1", email: "admin@example.com",
          firebase: { sign_in_provider: "google.com" },
          // No tenantId claim — tenant must come from the profile.
        }) } as any,
      { findByUidWithFallback: jest.fn().mockResolvedValue({
          uid: "uid1", email: "admin@example.com", role: "admin",
          tenantId: "tenant_ghs", onboardingRequired: false }) } as any,
      { sync: jest.fn().mockResolvedValue(undefined) } as any,
      { findByAuthUidOrEmail: jest.fn().mockResolvedValue(null) } as any,
      audit as any
    );
    await service.processLogin("tok", { requestId: "r1", ip: "1.2.3.4" } as any);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      action: "auth.sign_in", userId: "uid1", tenantId: "tenant_ghs",
      entityType: "session",
      metadata: expect.objectContaining({ email: "admin@example.com", provider: "google.com", ip: "1.2.3.4" }),
    }));
    const entry = audit.log.mock.calls[0][0];
    expect(matchesAuditSearch(entry, "auth.sign_in")).toBe(true);
    expect(matchesAuditSearch(entry, "admin@example.com")).toBe(true);
    expect(matchesAuditSearch(entry, "google.com")).toBe(true);
  });
  it("audit failure never blocks sign-in; guest without tenant writes nothing", async () => {
    const audit = { log: jest.fn().mockRejectedValue(new Error("down")) };
    const service = new AuthService(
      { verifyIdToken: jest.fn().mockResolvedValue({ uid: "u2", email: "g@example.com", firebase: { sign_in_provider: "password" } }) } as any,
      { findByUidWithFallback: jest.fn().mockResolvedValue({ uid: "u2", email: "g@example.com", role: "guest", tenantId: null, onboardingRequired: true }) } as any,
      { sync: jest.fn().mockResolvedValue(undefined) } as any,
      { findByAuthUidOrEmail: jest.fn().mockResolvedValue(null) } as any,
      audit as any
    );
    const res = await service.processLogin("tok", { requestId: "r2", ip: "1.2.3.4" } as any);
    expect(res.success).toBe(true);
    expect(audit.log).not.toHaveBeenCalled();
  });
});
