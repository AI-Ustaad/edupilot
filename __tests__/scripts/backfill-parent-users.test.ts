// F1-residual: unit tests for the parent-profile backfill decision
// function in scripts/migrations/backfill-parent-users.ts.
// Fixtures only — no Firestore, no Auth, no production connection.
import {
  resolveBackfillAction,
  parseArgs,
  type ParentRecordLike,
  type UsersDocLike,
} from "../../scripts/migrations/backfill-parent-users";

const parent = (overrides: Partial<ParentRecordLike> = {}): ParentRecordLike => ({
  id: "parent-uid-123",
  userId: "parent-uid-123",
  email: "test-parent-portal-20261207@gmail.com",
  tenantId: "tenant_ghs_sahiwal",
  ...overrides,
});

const usersDoc = (overrides: Partial<UsersDocLike> = {}): UsersDocLike => ({
  uid: "parent-uid-123",
  role: "parent",
  tenantId: "tenant_ghs_sahiwal",
  ...overrides,
});

describe("resolveBackfillAction", () => {
  it("creates the profile when a parent record exists but no users doc does (TEST-parent case)", () => {
    expect(resolveBackfillAction(null, parent()).action).toBe("create-parent-profile");
  });

  it("skips a user with no users doc and no parent record (not a parent)", () => {
    expect(resolveBackfillAction(null, null).action).toBe("skip-no-parent-record");
  });

  it("skips a profile that already has role parent", () => {
    expect(resolveBackfillAction(usersDoc(), parent()).action).toBe("skip-already-provisioned");
  });

  it("flags (never auto-creates) a profile whose role disagrees with its parent record", () => {
    // The old fallback minted such parents as "admin". Auto-correcting
    // could demote a deliberate admin who is also a parent, so the
    // script reports it for the owner instead of writing.
    const result = resolveBackfillAction(usersDoc({ role: "admin" }), parent());
    expect(result.action).toBe("review-role-mismatch");
    expect(result.reason).toMatch(/never auto-corrected/);
  });

  it("skips a non-parent users profile with no parent record", () => {
    expect(
      resolveBackfillAction(usersDoc({ role: "teacher", tenantId: "tenant_x" }), null).action
    ).toBe("skip-no-parent-record");
  });
});

describe("parseArgs", () => {
  it("is dry-run by default", () => {
    const args = parseArgs([]);
    expect(args.apply).toBe(false);
    expect(args.ownerApproval).toBe(false);
  });

  it("--apply requires --i-have-owner-approval", () => {
    expect(() => parseArgs(["--apply"])).toThrow(/--i-have-owner-approval/);
    expect(parseArgs(["--apply", "--i-have-owner-approval"]).apply).toBe(true);
  });

  it("accepts --tenant and --email filters", () => {
    const args = parseArgs(["--tenant", "tenant_ghs_sahiwal", "--email", "test-parent-portal-20261207@gmail.com"]);
    expect(args.tenant).toBe("tenant_ghs_sahiwal");
    expect(args.email).toBe("test-parent-portal-20261207@gmail.com");
  });

  it("rejects unknown arguments", () => {
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown argument/);
  });
});
