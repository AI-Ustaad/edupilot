/**
 * backfill-parent-users.ts — F1-residual backfill for parent `users/{uid}`
 * profiles that were never written.
 *
 * Background: before F1, parent creation wrote the Firebase Auth user and
 * the `parents` document but never the `users/{uid}` profile. On first
 * login `processLogin` then minted those parents as "admin" and
 * parent-login 403'd them (role !== "parent"). The login fallback is now
 * fixed (a parent record provisions role "parent"; anything else gets
 * least-privilege "guest"), but pre-existing parents still lack a `users`
 * profile — e.g. the TEST parent test-parent-portal-20261207@gmail.com.
 * This script creates the missing profiles from the authoritative parent
 * record (role "parent", the parent document's tenantId).
 *
 * DO NOT RUN AGAINST PRODUCTION without the owner's explicit written
 * approval. The script is DRY-RUN BY DEFAULT: without --apply it only
 * prints what it would change and writes a JSON report. --apply
 * additionally requires --i-have-owner-approval. It only CREATES missing
 * `users` documents — it never deletes anything, and it never overwrites
 * an existing `users` document: a profile whose role disagrees with its
 * parent record (e.g. role "admin" minted by the old fallback) is
 * reported as `review-role-mismatch` for the owner to decide — it is
 * NOT auto-corrected, because the account may deliberately hold that
 * role (e.g. a staff member who is also a parent).
 *
 * Usage (CommonJS mode is required — plain ts-node reparses this file as
 * ESM, where `require.main` is undefined):
 *   npx ts-node --compiler-options '{"module":"commonjs"}' -r tsconfig-paths/register \
 *     scripts/migrations/backfill-parent-users.ts [--tenant <tenantId>] [--email <email>] [--out report.json]
 *   # ... with --apply --i-have-owner-approval to actually create the profiles.
 *   # ... with --email test-parent-portal-20261207@gmail.com to backfill one account.
 */

export interface AuthUserLike {
  uid: string;
  email?: string | null;
}

export interface ParentRecordLike {
  id: string;
  userId?: unknown;
  email?: unknown;
  tenantId?: unknown;
  [key: string]: unknown;
}

export interface UsersDocLike {
  uid: string;
  role?: unknown;
  tenantId?: unknown;
  [key: string]: unknown;
}

export type BackfillAction =
  | "create-parent-profile"
  | "skip-already-provisioned"
  | "skip-no-parent-record"
  | "review-role-mismatch";

/**
 * Pure decision function — no I/O, safe to unit-test with fixtures.
 * `usersDoc` is the existing users/{uid} profile (null when absent);
 * `parent` is the parent record found by Auth UID / userId / email
 * (null when none exists).
 */
export function resolveBackfillAction(
  usersDoc: UsersDocLike | null,
  parent: ParentRecordLike | null
): { action: BackfillAction; reason: string } {
  if (!usersDoc && !parent) {
    return {
      action: "skip-no-parent-record",
      reason: "No users profile and no parent record — not a parent; leave unprovisioned.",
    };
  }
  if (!usersDoc && parent) {
    return {
      action: "create-parent-profile",
      reason: `Parent record ${parent.id} exists but no users profile — create role "parent".`,
    };
  }
  if (usersDoc && usersDoc.role === "parent") {
    return {
      action: "skip-already-provisioned",
      reason: "Users profile already has role \"parent\".",
    };
  }
  if (usersDoc && parent) {
    return {
      action: "review-role-mismatch",
      reason:
        `Users profile has role "${String(usersDoc.role ?? "")}" but a parent record ` +
        `${parent.id} exists — owner must decide; never auto-corrected by this script.`,
    };
  }
  return {
    action: "skip-no-parent-record",
    reason: "Users profile exists and no parent record — not a parent backfill candidate.",
  };
}

export interface BackfillArgs {
  tenant: string;
  email: string;
  apply: boolean;
  out: string;
  ownerApproval: boolean;
}

export function parseArgs(argv: string[]): BackfillArgs {
  const args: BackfillArgs = {
    tenant: "",
    email: "",
    apply: false,
    out: "./backfill-parent-users-report.json",
    ownerApproval: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--tenant") args.tenant = argv[++i] ?? "";
    else if (a === "--email") args.email = argv[++i] ?? "";
    else if (a === "--apply") args.apply = true;
    else if (a === "--out") args.out = argv[++i] ?? args.out;
    else if (a === "--i-have-owner-approval") args.ownerApproval = true;
    else if (a === "--help" || a === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (args.apply && !args.ownerApproval) {
    throw new Error("--apply requires --i-have-owner-approval (owner approval in writing)");
  }
  return args;
}

function printUsage(): void {
  // eslint-disable-next-line no-console
  console.log(
    [
      "backfill-parent-users.ts [--tenant <id>] [--email <email>] [--apply --i-have-owner-approval] [--out report.json]",
      "  No --apply            : dry run only (default). Prints the table and writes the JSON report.",
      "  --apply               : creates missing users profiles (role \"parent\"). Requires --i-have-owner-approval.",
      "  --tenant <id>         : only backfill parents whose parent record belongs to this tenant.",
      "  --email <email>       : only backfill this one Auth user (e.g. the TEST parent).",
      "  review-role-mismatch  : reported only, never auto-written, even with --apply.",
    ].join("\n")
  );
}

interface ReportEntry {
  uid: string;
  email: string;
  parentDocId: string;
  tenantId: string | null;
  action: BackfillAction;
  reason: string;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // Lazy import: importing this module (e.g. for the unit-tested resolver)
  // must never initialise Firebase or touch Firestore/Auth.
  const { adminAuth, adminDb } = await import("@/lib/firebase-admin");
  const { FieldValue } = await import("firebase-admin/firestore");
  const fs = await import("fs");

  const entries: ReportEntry[] = [];
  let scanned = 0;
  let nextPageToken: string | undefined;

  do {
    const page = await adminAuth.listUsers(1000, nextPageToken);
    nextPageToken = page.pageToken;

    for (const authUser of page.users) {
      const uid = authUser.uid as string;
      const email = (authUser.email as string | undefined) || "";
      if (args.email && email.toLowerCase() !== args.email.toLowerCase()) continue;
      scanned++;

      // 1. Existing users profile? By UID first, then by email (same
      // fallback order as UserRepository.findByUidWithFallback).
      let usersDoc: UsersDocLike | null = null;
      const byUid = await adminDb.collection("users").doc(uid).get();
      if (byUid.exists) {
        usersDoc = { uid, ...((byUid.data() as Record<string, unknown>) || {}) };
      } else if (email) {
        const byEmail = await adminDb.collection("users").where("email", "==", email).get();
        if (!byEmail.empty) {
          const doc = byEmail.docs[0];
          usersDoc = { uid: doc.id, ...((doc.data() as Record<string, unknown>) || {}) };
        }
      }

      // 2. Parent record? Doc ID == Auth UID (new parents), else the
      // `userId` field (legacy docs), else the email.
      let parent: ParentRecordLike | null = null;
      const parentById = await adminDb.collection("parents").doc(uid).get();
      if (parentById.exists) {
        parent = { id: parentById.id, ...((parentById.data() as Record<string, unknown>) || {}) };
      } else {
        const byUserId = await adminDb.collection("parents").where("userId", "==", uid).get();
        if (!byUserId.empty) {
          const doc = byUserId.docs[0];
          parent = { id: doc.id, ...((doc.data() as Record<string, unknown>) || {}) };
        } else if (email) {
          const byEmail = await adminDb.collection("parents").where("email", "==", email).get();
          if (!byEmail.empty) {
            const doc = byEmail.docs[0];
            parent = { id: doc.id, ...((doc.data() as Record<string, unknown>) || {}) };
          }
        }
      }

      // 3. Tenant filter (when given): only parents of this tenant.
      if (args.tenant && parent && String(parent.tenantId ?? "") !== args.tenant) {
        parent = null;
      }

      const { action, reason } = resolveBackfillAction(usersDoc, parent);
      const tenantId =
        parent && typeof parent.tenantId === "string"
          ? parent.tenantId
          : usersDoc && typeof usersDoc.tenantId === "string"
            ? usersDoc.tenantId
            : null;

      entries.push({
        uid,
        email,
        parentDocId: parent ? parent.id : "",
        tenantId,
        action,
        reason,
      });

      if (args.apply && action === "create-parent-profile" && parent) {
        await adminDb
          .collection("users")
          .doc(uid)
          .set({
            email,
            role: "parent",
            tenantId: typeof parent.tenantId === "string" ? parent.tenantId : null,
            onboardingRequired: false,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
      }
    }
  } while (nextPageToken);

  const totals = entries.reduce<Record<string, number>>((acc, e) => {
    acc[e.action] = (acc[e.action] ?? 0) + 1;
    return acc;
  }, {});

  const report = {
    mode: "backfill-parent-users",
    tenantFilter: args.tenant || null,
    emailFilter: args.email || null,
    dryRun: !args.apply,
    generatedAt: new Date().toISOString(),
    scannedAuthUsers: scanned,
    totals,
    entries,
  };

  // eslint-disable-next-line no-console
  console.log(
    `\n[backfill-parent-users] dryRun=${!args.apply} scanned=${scanned} totals=${JSON.stringify(totals)}`
  );
  const actionable = entries.filter((e) => e.action !== "skip-no-parent-record");
  if (actionable.length > 0) {
    // eslint-disable-next-line no-console
    console.table(
      actionable.map(({ uid, email, parentDocId, tenantId, action }) => ({
        uid,
        email,
        parentDocId,
        tenantId,
        action,
      }))
    );
  } else {
    // eslint-disable-next-line no-console
    console.log("No parent backfill candidates found.");
  }
  fs.writeFileSync(args.out, JSON.stringify(report, null, 2));
  // eslint-disable-next-line no-console
  console.log(`Report written to ${args.out}`);
}

if (require.main === module) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error("backfill-parent-users failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
