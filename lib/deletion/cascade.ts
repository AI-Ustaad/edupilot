// lib/deletion/cascade.ts
// N28 — cascade-delete orphans.
//
// Root cause: StudentService.delete / StaffService.delete removed only the
// person's own document. Every dependent record kept referencing them:
// a deleted student's fee record, guardian link, leave, attendance and
// academic records stayed live; a deleted staff member stayed on as teacher
// in timetable rows, in leave requests and in payroll. The STAFF_DELETED
// subscriber's "cleanup cascade" only invalidated the dashboard cache.
//
// These helpers delete (or unlink/clear) every dependent record of a deleted
// person, and are called from the service delete paths so every caller
// (UI delete dialog, admin delete route) gets the cascade.
//
// Design notes:
// - Tenant-only queries + filtering in JS. Composite (tenantId + link-field)
//   queries need Firestore composite indexes that do not exist for most of
//   these pairs (the same trap as B27's quota guard, which failed open) —
//   a tenant-only single-field query needs no index and always runs.
// - Each collection step is individually guarded: a failing step logs a
//   warning and returns 0, never aborting the remaining steps and never
//   failing the person delete itself. The returned counts say what was
//   actually removed, so a silent no-op is impossible to miss.
// - Skills live inside marks documents (marksService.recordSkill upserts a
//   `skills` field on the marks record), so deleting marks removes skills.
// - Timetable entries store the teacher as a free-text name
//   (TimetableEntry.teacher), so the staff cascade matches the stored name
//   case-insensitively (and teacherId when present).
import { logger } from "@/lib/logger/logger";

export interface CascadeDeleteResult {
  [collection: string]: number;
}

/**
 * T11: the minimal store surface the cascade needs, as a repository
 * interface — NOT a Firestore handle. Services pass a
 * FirestoreCascadeStore (repositories/cascade-store.repository.ts);
 * the cascade itself never imports adminDb and never sees a db object.
 * (The old CascadeDb shape — collection().where().get() + doc refs —
 * is gone; tests now fake this interface instead.)
 */
export interface CascadeDoc {
  id: string;
  data: Record<string, any>;
}

export interface CascadeStore {
  /** All docs of one collection for one tenant (single-field query). */
  listByTenant(collection: string, tenantId: string): Promise<CascadeDoc[]>;
  deleteDoc(collection: string, id: string): Promise<void>;
  updateDoc(collection: string, id: string, data: Record<string, unknown>): Promise<void>;
}

function normalizeName(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** All docs of one collection for one tenant (single-field query: no composite index needed). */
async function listTenantDocs(
  store: CascadeStore,
  collection: string,
  tenantId: string
): Promise<CascadeDoc[]> {
  try {
    return (await store.listByTenant(collection, tenantId)) ?? [];
  } catch (err) {
    logger.warn("[CascadeDelete] Could not list tenant docs", {
      metadata: { collection, tenantId, err },
    });
    return [];
  }
}

/** Delete every tenant doc in `collection` whose data matches `predicate`. Returns how many were deleted. */
async function deleteMatchingDocs(
  store: CascadeStore,
  collection: string,
  tenantId: string,
  predicate: (data: Record<string, any>) => boolean
): Promise<number> {
  const docs = await listTenantDocs(store, collection, tenantId);
  let removed = 0;
  for (const doc of docs) {
    const data: Record<string, any> = doc.data || {};
    if (!predicate(data)) continue;
    try {
      await store.deleteDoc(collection, doc.id);
      removed += 1;
    } catch (err) {
      logger.warn("[CascadeDelete] Could not delete dependent doc", {
        metadata: { collection, docId: doc.id, tenantId, err },
      });
    }
  }
  return removed;
}

/** Update every tenant doc in `collection` whose data matches `predicate`. Returns how many were updated. */
async function updateMatchingDocs(
  store: CascadeStore,
  collection: string,
  tenantId: string,
  predicate: (data: Record<string, any>) => boolean,
  patch: (data: Record<string, any>) => Record<string, unknown>
): Promise<number> {
  const docs = await listTenantDocs(store, collection, tenantId);
  let updated = 0;
  for (const doc of docs) {
    const data: Record<string, any> = doc.data || {};
    if (!predicate(data)) continue;
    try {
      await store.updateDoc(collection, doc.id, patch(data));
      updated += 1;
    } catch (err) {
      logger.warn("[CascadeDelete] Could not update dependent doc", {
        metadata: { collection, docId: doc.id, tenantId, err },
      });
    }
  }
  return updated;
}

/**
 * Cascade for a deleted student. Removes the student's fee, invoice,
 * attendance, marks (skills live inside marks docs), behavior and leave
 * records, and unlinks the student from guardian records — deleting a
 * guardian record only when the student was its last linked child.
 */
export async function cascadeDeleteStudent(
  store: CascadeStore,
  tenantId: string,
  studentId: string
): Promise<CascadeDeleteResult> {
  const removed: CascadeDeleteResult = {};

  // Hard-delete dependent records keyed by studentId.
  const linked: Array<[string, string]> = [
    ["fees", "studentId"],
    ["invoices", "studentId"],
    ["attendance", "studentId"],
    ["marks", "studentId"],
    ["behavior_logs", "studentId"],
    // Defensive: leave requests are staff-typed today, but the doc shape
    // allows extra fields and the audit lists student leave requests among
    // the orphans — remove any that reference the student.
    ["leave_requests", "studentId"],
  ];
  for (const [collection, field] of linked) {
    removed[collection] = await deleteMatchingDocs(store, collection, tenantId, (d) => d[field] === studentId);
  }

  // Guardian link: parent docs carry studentIds: string[]. Unlink the
  // student; delete the parent record only when no child remains, so a
  // guardian shared by siblings survives for the other children.
  const parents = await listTenantDocs(store, "parents", tenantId);
  let unlinked = 0;
  let parentsRemoved = 0;
  for (const doc of parents) {
    const data: Record<string, any> = doc.data || {};
    const studentIds = Array.isArray(data.studentIds) ? data.studentIds : [];
    if (!studentIds.includes(studentId)) continue;
    const remaining = studentIds.filter((id: unknown) => id !== studentId);
    try {
      if (remaining.length === 0) {
        await store.deleteDoc("parents", doc.id);
        parentsRemoved += 1;
      } else {
        await store.updateDoc("parents", doc.id, { studentIds: remaining, updatedAt: new Date().toISOString() });
        unlinked += 1;
      }
    } catch (err) {
      logger.warn("[CascadeDelete] Could not unlink guardian", {
        metadata: { docId: doc.id, tenantId, err },
      });
    }
  }
  removed.parents = parentsRemoved;
  removed.parentsUnlinked = unlinked;

  return removed;
}

/**
 * Cascade for a deleted staff member. Removes the staff member's leave
 * requests, payroll records and timetable assignments, clears the
 * class-teacher link on sections they taught, clears them as a substitute
 * on other teachers' leaves, and removes their linked login account.
 * The section itself is kept — only the link to the deleted person is cut.
 */
export async function cascadeDeleteStaff(
  store: CascadeStore,
  tenantId: string,
  staffId: string,
  staffFullName?: string
): Promise<CascadeDeleteResult> {
  const removed: CascadeDeleteResult = {};

  removed.leave_requests = await deleteMatchingDocs(
    store,
    "leave_requests",
    tenantId,
    (d) => d.teacherId === staffId
  );

  // A leave owned by another teacher must survive — only the substitute
  // reference to the deleted person is cleared.
  removed.leave_substitute_cleared = await updateMatchingDocs(
    store,
    "leave_requests",
    tenantId,
    (d) => d.substituteTeacherId === staffId,
    () => ({ substituteTeacherId: null, updatedAt: new Date().toISOString() })
  );

  removed.payroll = await deleteMatchingDocs(store, "payroll", tenantId, (d) => d.staffId === staffId);

  // Timetable entries store the teacher as a free-text name; match it
  // case-insensitively (and teacherId when a doc carries one).
  const name = normalizeName(staffFullName);
  removed.timetable_entries = name
    ? await deleteMatchingDocs(
        store,
        "timetable_entries",
        tenantId,
        (d) => d.teacherId === staffId || normalizeName(d.teacher) === name
      )
    : 0;

  removed.sections_cleared = await updateMatchingDocs(
    store,
    "sections",
    tenantId,
    (d) => d.classTeacherId === staffId,
    () => ({
      classTeacherId: null,
      classTeacherName: "",
      incharge: "",
      updatedAt: new Date().toISOString(),
    })
  );

  // Linked login account: a deleted staff member must not keep a sign-in.
  removed.users = await deleteMatchingDocs(store, "users", tenantId, (d) => d.staffId === staffId);

  return removed;
}
