/**
 * cleanup-fabricated-marks.ts — T1 (P0) cleanup for marks fabricated by the
 * old read-time "self-healing" in services/marks.service.ts (removed in T1).
 *
 * DO NOT RUN AGAINST PRODUCTION without the owner's explicit written
 * approval. The script is DRY-RUN BY DEFAULT: without --apply it only
 * prints what it would change and writes a JSON report. --apply additionally
 * requires --i-have-owner-approval, and it SOFT-DELETES (never hard-deletes).
 *
 * Usage (CommonJS mode is required — plain ts-node reparses this file as
 * ESM, where `require.main` is undefined):
 *   npx ts-node --compiler-options '{"module":"commonjs"}' -r tsconfig-paths/register \
 *     scripts/migrations/cleanup-fabricated-marks.ts --tenant <tenantId> [--out report.json]
 *   # ... with --apply --i-have-owner-approval to actually soft-delete.
 *   # ... with --rekey-science instead to rekey legacy "Science" docs to
 *   #     "General Science" (also dry-run by default).
 *
 * ===========================================================================
 * SIGNATURE OF A SEEDED (FABRICATED) DOC — how it was determined
 * ===========================================================================
 * Real entries are written by MarksService.saveMark() (and the saveSkills
 * create path). saveMark() upserts a payload that ALWAYS includes
 * `createdBy: userId` and `updatedBy: userId`. MarksRepository.upsert()
 * additionally stamps `updatedAt` (server timestamp, merge:true) on EVERY
 * write — seeded and real alike — so `updatedAt` does NOT discriminate.
 * `createdAt` is set by NEITHER path, so it must NOT be used either.
 *
 * The old seeding code in listMarks()/getAggregatedResults() upserted
 * payloads with NO createdBy / updatedBy at all (only studentId,
 * studentName, rollNumber, classGrade, section, term, examType,
 * academicYear, subject, marksObtained, totalMarks, percentage, grade,
 * deleted:false). Therefore a doc is a fabricated seed iff ALL of:
 *   1. id matches `${studentId}_FinalExams_{Mathematics|English|GeneralScience}`
 *      or `${studentId}_1stTerm_{PakistanStudies|English|Mathematics}` — the
 *      exact id shapes the seeding code built (saveMark() builds the same
 *      shape, which is why the id alone is NOT sufficient); AND
 *   2. it carries NEITHER `createdBy` NOR `updatedBy` (the metadata real
 *      entries always carry); AND
 *   3. marksObtained equals the exact seeded value for that (term, subject):
 *        Final Exams: Mathematics 90, English 85, General Science 88
 *        1st Term:    Pakistan Studies 65, English 88, Mathematics 92
 *      The seeding code also wrote a second Class 1 pair for the same ids
 *      (English 80, Mathematics 85); those two values are included for
 *      1st Term English / Mathematics because they come from the identical
 *      code path and can never be a real saveMark() entry without
 *      createdBy/updatedBy. A real teacher-entered mark with the same value
 *      is protected by rule (2) — it always has createdBy/updatedBy.
 *   4. it is not already soft-deleted (deleted !== true).
 *
 * Legacy "Science" docs (subject exactly "Science", any term) are handled
 * separately with --rekey-science: the rekey creates the canonical
 * `${studentId}_${term}_GeneralScience` doc and soft-deletes the legacy one.
 */

export interface MarkDocLike {
  id: string;
  studentId?: unknown;
  subject?: unknown;
  term?: unknown;
  examType?: unknown;
  marksObtained?: unknown;
  createdBy?: unknown;
  updatedBy?: unknown;
  deleted?: unknown;
  [key: string]: unknown;
}

/** Seeded values per (term, subject). See header for provenance. */
export const FABRICATED_SEED_VALUES: Record<string, Record<string, number[]>> = {
  FinalExams: {
    Mathematics: [90],
    English: [85],
    GeneralScience: [88],
  },
  "1stTerm": {
    PakistanStudies: [65],
    English: [88, 80],
    Mathematics: [92, 85],
  },
};

const SEED_ID_PATTERN =
  /^(.+)_(FinalExams|1stTerm)_(Mathematics|English|GeneralScience|PakistanStudies)$/;

/**
 * True iff the doc matches the fabricated-seed signature documented above.
 * Pure function — no I/O, safe to unit-test with fixtures.
 */
export function isFabricatedSeedDoc(doc: MarkDocLike): boolean {
  if (!doc || typeof doc.id !== "string") return false;
  if (doc.deleted === true) return false;
  // Rule 2: real entries always carry createdBy AND updatedBy.
  if (doc.createdBy != null || doc.updatedBy != null) return false;

  const match = SEED_ID_PATTERN.exec(doc.id);
  if (!match) return false;
  const term = match[2];
  const subject = match[3];

  const allowed = FABRICATED_SEED_VALUES[term]?.[subject];
  if (!allowed) return false;

  // Rule 3: exact seeded value for this (term, subject).
  const value = typeof doc.marksObtained === "number" ? doc.marksObtained : Number(doc.marksObtained);
  return allowed.includes(value);
}

/** True iff the doc is a legacy "Science" doc awaiting the rekey migration. */
export function isLegacyScienceDoc(doc: MarkDocLike): boolean {
  if (!doc || doc.deleted === true) return false;
  return String(doc.subject ?? "").trim().toLowerCase() === "science";
}

/** Canonical doc id for the rekeyed "General Science" copy of a legacy doc. */
export function rekeyedGeneralScienceId(doc: MarkDocLike): string {
  const term = String(doc.term ?? doc.examType ?? "FinalExams").replace(/\s+/g, "");
  return `${String(doc.studentId)}_${term}_GeneralScience`;
}

export interface CleanupArgs {
  tenant: string;
  apply: boolean;
  out: string;
  ownerApproval: boolean;
  rekeyScience: boolean;
}

export function parseArgs(argv: string[]): CleanupArgs {
  const args: CleanupArgs = {
    tenant: "",
    apply: false,
    out: "./cleanup-fabricated-marks-report.json",
    ownerApproval: false,
    rekeyScience: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--tenant") args.tenant = argv[++i] ?? "";
    else if (a === "--apply") args.apply = true;
    else if (a === "--out") args.out = argv[++i] ?? args.out;
    else if (a === "--i-have-owner-approval") args.ownerApproval = true;
    else if (a === "--rekey-science") args.rekeyScience = true;
    else if (a === "--help" || a === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!args.tenant) throw new Error("--tenant <id> is required");
  if (args.apply && !args.ownerApproval) {
    throw new Error("--apply requires --i-have-owner-approval (owner approval in writing)");
  }
  return args;
}

function printUsage(): void {
  // eslint-disable-next-line no-console
  console.log(
    [
      "cleanup-fabricated-marks.ts --tenant <id> [--apply --i-have-owner-approval] [--out report.json] [--rekey-science]",
      "  No --apply            : dry run only (default). Prints the table and writes the JSON report.",
      "  --apply               : soft-deletes matches (deleted:true, deletedReason set). Requires --i-have-owner-approval.",
      "  --rekey-science       : legacy Science -> General Science rekey mode (also dry-run by default).",
    ].join("\n"),
  );
}

interface ReportEntry {
  docId: string;
  studentId: string;
  subject: string;
  term: string;
  value: number | null;
  action: string;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // Lazy import: importing this module (e.g. for the unit-tested matcher)
  // must never initialise Firebase or touch Firestore.
  const { adminDb } = await import("@/lib/firebase-admin");
  const { FieldValue } = await import("firebase-admin/firestore");
  const fs = await import("fs");

  const snapshot = await adminDb
    .collection("marks")
    .where("tenantId", "==", args.tenant)
    .where("deleted", "==", false)
    .get();
  const docs = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })) as MarkDocLike[];

  const mode = args.rekeyScience ? "rekey-science" : "cleanup-fabricated-seeds";
  const entries: ReportEntry[] = [];

  if (args.rekeyScience) {
    for (const doc of docs) {
      if (!isLegacyScienceDoc(doc)) continue;
      const targetId = rekeyedGeneralScienceId(doc);
      const targetExists = docs.some((d) => d.id === targetId) || (await adminDb.collection("marks").doc(targetId).get()).exists;
      entries.push({
        docId: doc.id,
        studentId: String(doc.studentId ?? ""),
        subject: String(doc.subject ?? ""),
        term: String(doc.term ?? doc.examType ?? ""),
        value: typeof doc.marksObtained === "number" ? doc.marksObtained : null,
        action: targetExists ? "soft-delete legacy doc (General Science copy already exists)" : `create ${targetId} + soft-delete legacy doc`,
      });
      if (args.apply) {
        if (!targetExists) {
          const { id: _id, ...rest } = doc;
          await adminDb.collection("marks").doc(targetId).set(
            { ...rest, subject: "General Science", updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        await adminDb.collection("marks").doc(doc.id).update({
          deleted: true,
          deletedReason: "rekeyed-to-general-science",
          deletedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  } else {
    for (const doc of docs) {
      if (!isFabricatedSeedDoc(doc)) continue;
      entries.push({
        docId: doc.id,
        studentId: String(doc.studentId ?? ""),
        subject: String(doc.subject ?? ""),
        term: String(doc.term ?? doc.examType ?? ""),
        value: typeof doc.marksObtained === "number" ? doc.marksObtained : null,
        action: "soft-delete (deleted:true, deletedReason:fabricated-seed-cleanup)",
      });
      if (args.apply) {
        await adminDb.collection("marks").doc(doc.id).update({
          deleted: true,
          deletedReason: "fabricated-seed-cleanup",
          deletedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }

  const report = {
    mode,
    tenant: args.tenant,
    dryRun: !args.apply,
    generatedAt: new Date().toISOString(),
    matched: entries.length,
    entries,
  };

  // eslint-disable-next-line no-console
  console.log(`\n[${mode}] tenant=${args.tenant} dryRun=${!args.apply} matched=${entries.length}`);
  if (entries.length > 0) {
    // eslint-disable-next-line no-console
    console.table(entries.map(({ docId, studentId, subject, value, action }) => ({ docId, student: studentId, subject, value, action })));
  } else {
    // eslint-disable-next-line no-console
    console.log("No matching documents found.");
  }
  fs.writeFileSync(args.out, JSON.stringify(report, null, 2));
  // eslint-disable-next-line no-console
  console.log(`Report written to ${args.out}`);
}

if (require.main === module) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error("cleanup-fabricated-marks failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
