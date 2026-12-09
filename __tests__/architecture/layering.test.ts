// T11: layering — no file under app/api/** may import @/lib/firebase-admin
// (i.e. touch Firestore directly). Firestore access lives in repositories/
// (via services or, following the established route pattern, via a repository
// instantiated in the route).
//
// T11 remainder: the same rule now covers services/** and lib/**.
//  - services/**: no allow-list — after the four service migrations
//    (fees, configuration, staff, student) no service file imports
//    @/lib/firebase-admin at all. Test files (*.test.ts) are excluded:
//    services/library.service.test.ts imports firebase-admin in a test.
//  - lib/**: the pre-existing direct adminDb users documented in
//    REMEDIATION_REPORT.md §3/T11 residual risk are OUT of scope to
//    migrate (subscribers, lib/ai/*, lib/audit.ts, lib/subscription.ts,
//    lib/stats.ts, lib/search/*) — they sit on ALLOW_LIB, so the test
//    still fails on any NEW direct adminDb import outside the list.
//    Three further pre-existing users found while extending the test
//    (lib/auth/auth-server.ts, lib/events/event-store.ts,
//    lib/workers/report.worker.tsx) are allow-listed with the same
//    out-of-scope class. lib/deletion/cascade.ts takes its store as a
//    parameter and does not import adminDb — it needs no entry.
//    lib/storage/providers/firebase-storage.provider.ts imports the
//    module for adminStorage only (no adminDb) — allow-listed as
//    storage-only and asserted never to reference adminDb.
//
// Two lists, both explicit and shrinking:
//  - ALLOW_AUTH_ONLY: may import the module for Firebase *Auth* (adminAuth)
//    only — the test asserts these files never reference `adminDb`.
//  - ALLOW_PENDING: still being migrated; each entry must move to
//    ALLOW_AUTH_ONLY (or out of the list entirely) as its T11 group lands.
//    A file may only be added here by a T11 commit that also removes one.
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

// file (relative to repo root) -> why it may still import @/lib/firebase-admin
const ALLOW_AUTH_ONLY: Record<string, string> = {
  // Pre-existing Auth-only routes (not in the T11 list): verify/revoke
  // session tokens via adminAuth; no Firestore access.
  "app/api/v1/auth/logout/route.ts": "adminAuth only (verify/revoke tokens)",
  "app/api/v1/auth/session/route.ts": "adminAuth only (verify/revoke tokens)",
  // adminAuth.setCustomUserClaims only; Firestore write moved to UserRepository [T11].
  "app/api/v1/users/register-school/route.ts": "adminAuth only",
  // adminAuth.getUserByEmail/deleteUser only; Firestore cleanup moved to MaintenanceRepository [T11].
  "app/api/v1/admin/clean-stuck-data/route.ts": "adminAuth only",
  // each moves here from ALLOW_PENDING once its adminDb use is gone.
};

// Not yet migrated at the time this test was written; each T11 commit below
// removes one entry from here (moving it to ALLOW_AUTH_ONLY if it still
// needs adminAuth, or dropping it entirely).
const ALLOW_PENDING: Record<string, string> = {
  // All seven T11 route groups are migrated; this list stays as the
  // shrinking-allow-list mechanism for future work.
};

// Pre-existing direct adminDb users in lib/** — OUT of scope for T11
// (REMEDIATION_REPORT.md §3/T11 residual risk, plus three further
// pre-existing users found while extending this test). Each entry must
// move OUT of this list (never be added to) as its file is migrated.
const ALLOW_LIB: Record<string, string> = {
  // Subscribers (T11 residual risk).
  "lib/events/subscribers/notification.subscriber.ts": "subscriber — out of scope (T11 residual)",
  "lib/subscribers/audit.subscriber.ts": "subscriber — out of scope (T11 residual)",
  "lib/subscribers/lifecycle.subscriber.ts": "subscriber — out of scope (T11 residual)",
  "lib/subscribers/staff-lifecycle.subscriber.ts": "subscriber — out of scope (T11 residual)",
  // lib/ai/* (T11 residual risk).
  "lib/ai/ai-quota-guard.ts": "lib/ai — out of scope (T11 residual)",
  "lib/ai/monitoring/UsageTracker.ts": "lib/ai — out of scope (T11 residual)",
  // Named single files (T11 residual risk).
  "lib/audit.ts": "out of scope (T11 residual)",
  "lib/subscription.ts": "out of scope (T11 residual)",
  "lib/stats.ts": "out of scope (T11 residual)",
  "lib/search/providers/firestore-search.provider.ts": "lib/search — out of scope (T11 residual)",
  // Pre-existing users not in the report's §3 list — same out-of-scope class.
  "lib/auth/auth-server.ts": "pre-existing adminDb user (users lookup + adminAuth) — out of scope",
  "lib/events/event-store.ts": "pre-existing adminDb user — out of scope",
  "lib/workers/report.worker.tsx": "pre-existing adminDb user — out of scope",
};

// Imports @/lib/firebase-admin for adminStorage only — never adminDb.
const ALLOW_LIB_STORAGE_ONLY: Record<string, string> = {
  "lib/storage/providers/firebase-storage.provider.ts": "adminStorage only, no adminDb",
};

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      collectTsFiles(full, out);
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function importsFirebaseAdmin(content: string): boolean {
  return content.includes("@/lib/firebase-admin");
}

describe("T11: API layering — routes must not import @/lib/firebase-admin", () => {
  const files = collectTsFiles(join(ROOT, "app/api"));

  it("no route file imports @/lib/firebase-admin except the explicit allow-lists", () => {
    const violations: string[] = [];
    for (const file of files) {
      const rel = file.slice(ROOT.length + 1).replace(/\\/g, "/");
      if (rel in ALLOW_AUTH_ONLY || rel in ALLOW_PENDING) continue;
      const content = readFileSync(file, "utf-8");
      const lines = content.split("\n");
      lines.forEach((line, idx) => {
        if (
          line.includes('from "@/lib/firebase-admin"') ||
          line.includes("from '@/lib/firebase-admin'")
        ) {
          violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it("allow-listed Auth-only files use firebase-admin for Auth only — never adminDb", () => {
    for (const rel of Object.keys(ALLOW_AUTH_ONLY)) {
      const content = readFileSync(join(ROOT, rel), "utf-8");
      expect(content).not.toContain("adminDb");
      expect(content).toContain("@/lib/firebase-admin");
    }
  });

  it("every allow-list entry still exists and still imports firebase-admin (no stale entries)", () => {
    for (const rel of [...Object.keys(ALLOW_AUTH_ONLY), ...Object.keys(ALLOW_PENDING)]) {
      const content = readFileSync(join(ROOT, rel), "utf-8");
      expect(importsFirebaseAdmin(content)).toBe(true);
    }
  });
});

// T11 remainder (e): the same import rule for services/** and lib/**.
// Test files are excluded — they legitimately import firebase-admin to
// mock it (e.g. services/library.service.test.ts).
function collectSourceFiles(dir: string): string[] {
  return collectTsFiles(dir).filter(
    (f) => !f.endsWith(".test.ts") && !f.endsWith(".spec.ts")
  );
}

function firebaseAdminImportViolations(files: string[], allowed: Set<string>): string[] {
  const violations: string[] = [];
  for (const file of files) {
    const rel = file.slice(ROOT.length + 1).replace(/\\/g, "/");
    if (allowed.has(rel)) continue;
    const content = readFileSync(file, "utf-8");
    content.split("\n").forEach((line, idx) => {
      if (
        line.includes('from "@/lib/firebase-admin"') ||
        line.includes("from '@/lib/firebase-admin'")
      ) {
        violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  return violations;
}

describe("T11: service layering — services must not import @/lib/firebase-admin", () => {
  it("no service file imports @/lib/firebase-admin", () => {
    expect(
      firebaseAdminImportViolations(collectSourceFiles(join(ROOT, "services")), new Set())
    ).toEqual([]);
  });
});

describe("T11: lib layering — lib must not import @/lib/firebase-admin except the explicit allow-list", () => {
  const allowed = new Set([
    ...Object.keys(ALLOW_LIB),
    ...Object.keys(ALLOW_LIB_STORAGE_ONLY),
  ]);

  it("no lib file imports @/lib/firebase-admin except the explicit allow-list", () => {
    expect(
      firebaseAdminImportViolations(collectSourceFiles(join(ROOT, "lib")), allowed)
    ).toEqual([]);
  });

  it("allow-listed storage-only file uses firebase-admin for storage only — never adminDb", () => {
    for (const rel of Object.keys(ALLOW_LIB_STORAGE_ONLY)) {
      const content = readFileSync(join(ROOT, rel), "utf-8");
      expect(content).not.toContain("adminDb");
      expect(content).toContain("@/lib/firebase-admin");
    }
  });

  it("every lib allow-list entry still exists and still imports firebase-admin (no stale entries)", () => {
    for (const rel of allowed) {
      const content = readFileSync(join(ROOT, rel), "utf-8");
      expect(importsFirebaseAdmin(content)).toBe(true);
    }
  });
});
