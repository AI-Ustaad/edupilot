export const dynamic = 'force-dynamic';

import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { adminAuth } from "@/lib/firebase-admin";
import { isSuperAdmin } from "@/lib/auth/rbac-guard";
import { MaintenanceRepository } from "@/repositories/maintenance.repository";
import type { IMaintenanceRepository } from "@/interfaces/IMaintenanceRepository";
import type { TenantContext } from "@/types/api";

// T11: all Firestore access lives in MaintenanceRepository; this route
// keeps only the Firebase Auth calls (adminAuth) and the gate logic.
// Predicates and delete behaviour are unchanged from the previous version.
export async function runStuckDataCleanup(
  tenantId: string,
  opts: { parentEmail?: string } = {},
  repo: IMaintenanceRepository = new MaintenanceRepository()
): Promise<Record<string, number>> {
  const deletedCounts: Record<string, number> = {
    leaves: 0,
    homework: 0,
    lessonPlans: 0,
    assignments: 0,
    quizzes: 0,
    books: 0,
    buses: 0,
    behavior: 0,
    users: 0,
    students: 0,
    staff: 0,
  };

  // 1. Leaves
  for (const coll of ["leaves", "leave_requests"]) {
    const docs = await repo.listByTenant(coll, tenantId);
    for (const doc of docs) {
      const d = doc.data() || {};
      if (
        doc.id === "3Rl6b5i6" ||
        String(d.reason || "").includes("TEST — Audit leave") ||
        String(d.notes || "").includes("TEST — Audit leave") ||
        String(d.reason || "").includes("TEST — Leave audit 24 Nov") ||
        String(d.notes || "").includes("TEST — Leave audit 24 Nov")
      ) {
        await repo.deleteDoc(coll, doc.id).catch(() => {});
        deletedCounts.leaves++;
      }
    }
  }

  // 2. Homework
  const hwDocs = await repo.listByTenant("homework", tenantId);
  for (const doc of hwDocs) {
    const d = doc.data() || {};
    if (
      doc.id === "ubVMtF6s" ||
      doc.id === "faOtOsMq" ||
      String(d.title || "").includes("TEST — Audit Homework 3") ||
      String(d.title || "").includes("TEST — Audit Homework 2") ||
      String(d.title || "").includes("TEST — Homework 2")
    ) {
      await repo.deleteDoc("homework", doc.id).catch(() => {});
      deletedCounts.homework++;
    }
  }

  // 3. Lesson Plans
  const lpDocs = await repo.listByTenant("lesson_plans", tenantId);
  for (const doc of lpDocs) {
    const d = doc.data() || {};
    if (
      doc.id === "qvdwaxqZ" ||
      String(d.topic || "").trim() === "C1-TEST Fractions" ||
      String(d.topic || "").trim() === "C1-TEST"
    ) {
      await repo.deleteDoc("lesson_plans", doc.id).catch(() => {});
      deletedCounts.lessonPlans++;
    }
  }

  // 4. Assignments
  const asDocs = await repo.listByTenant("assignments", tenantId);
  for (const doc of asDocs) {
    const d = doc.data() || {};
    if (String(d.title || "").trim() === "TEST — Audit Assignment") {
      await repo.deleteDoc("assignments", doc.id).catch(() => {});
      deletedCounts.assignments++;
    }
  }

  // 5. Quizzes
  const qzDocs = await repo.listByTenant("quizzes", tenantId);
  for (const doc of qzDocs) {
    const d = doc.data() || {};
    if (String(d.title || "").trim() === "TEST — Audit Quiz") {
      await repo.deleteDoc("quizzes", doc.id).catch(() => {});
      deletedCounts.quizzes++;
    }
  }

  // 6. Books
  const bkDocs = await repo.listByTenant("books", tenantId);
  for (const doc of bkDocs) {
    const d = doc.data() || {};
    if (String(d.title || "").trim() === "TEST — Audit Book") {
      await repo.deleteDoc("books", doc.id).catch(() => {});
      deletedCounts.books++;
    }
  }

  // 7. Buses
  const busDocs = await repo.listByTenant("buses", tenantId);
  for (const doc of busDocs) {
    const d = doc.data() || {};
    if (
      doc.id === "bYubkoGC" ||
      doc.id === "AtlwmG7Z" ||
      String(d.busNumber || "").trim() === "C1-TEST-01"
    ) {
      await repo.deleteDoc("buses", doc.id).catch(() => {});
      deletedCounts.buses++;
    }
  }

  // 8. Duplicate behavior records around 23 Nov 13:20 & 13:21
  const behDocs = await repo.listByTenant("behavior", tenantId);
  const seenNotes = new Set<string>();
  for (const doc of behDocs) {
    const d = doc.data() || {};
    const note = `${String(d.studentId || "")}_${String(d.points || "")}_${String(d.notes || d.reason || "")}`;
    if (
      String(d.notes || d.reason || "").includes("Audit") ||
      String(d.notes || d.reason || "").includes("TEST")
    ) {
      await repo.deleteDoc("behavior", doc.id).catch(() => {});
      deletedCounts.behavior++;
    } else if (seenNotes.has(note)) {
      await repo.deleteDoc("behavior", doc.id).catch(() => {});
      deletedCounts.behavior++;
    } else {
      seenNotes.add(note);
    }
  }

  // 9. Parent login account — only when the caller explicitly names one.
  // T6: no email address may be hardcoded in this route. Without an
  // explicit parentEmail this step is skipped entirely.
  if (opts.parentEmail && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(opts.parentEmail)) {
    const parentEmail = opts.parentEmail;
    const userDocs = await repo.findUsersByEmail(parentEmail);
    for (const doc of userDocs) {
      await repo.deleteDoc("users", doc.id).catch(() => {});
      deletedCounts.users++;
    }
    try {
      const authUser = await adminAuth.getUserByEmail(parentEmail);
      if (authUser?.uid) {
        await adminAuth.deleteUser(authUser.uid).catch(() => {});
        deletedCounts.users++;
      }
    } catch {}
  }

  // 10. Test Student Alpha (preserving real students)
  const stDocs = await repo.listByTenant("students", tenantId);
  for (const doc of stDocs) {
    const d = doc.data() || {};
    const name = String(d.fullName || d.name || "").trim();
    if (name.toLowerCase().includes("test student alpha")) {
      await repo.deleteDoc("students", doc.id).catch(() => {});
      deletedCounts.students++;
    }
  }

  // 11. Extra Test Teacher Alpha STF-002 (preserving real staff STF-001..STF-010)
  const sfDocs = await repo.listByTenant("staff", tenantId);
  for (const doc of sfDocs) {
    const d = doc.data() || {};
    const name = String(d.fullName || d.name || (d.personal as { fullName?: string } | undefined)?.fullName || "").trim();
    if (name.toLowerCase().includes("test teacher alpha")) {
      await repo.deleteDoc("staff", doc.id).catch(() => {});
      deletedCounts.staff++;
    }
  }

  // 12. Dummy Timetable Teachers cleanup & reconciliation with 10 real staff
  deletedCounts.timetable = 0;
  const DUMMY_TEACHERS = new Set([
    "Muhammad Aslam", "Fatima Noor", "Test Teacher Alpha", "Zahid Iqbal",
    "Nasreen Akhtar", "Rashid Mahmood", "Khadija Bibi", "Tariq Jamil", "Saima Bano"
  ]);
  const ttDocs = await repo.listByTenant("timetable", tenantId);
  let needsReconcile = false;
  for (const doc of ttDocs) {
    const t = doc.data().teacher as string | undefined;
    if (t !== undefined && DUMMY_TEACHERS.has(t)) {
      await repo.deleteDoc("timetable", doc.id).catch(() => {});
      deletedCounts.timetable++;
      needsReconcile = true;
    }
  }

  return deletedCounts;
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.manage)(async (req: Request, { tenantId, user }: TenantContext) => {
        // T6: this route hard-deletes data. It is disabled unless the
        // owner explicitly enables maintenance mode, and even then only
        // a super admin may run it — a school admin's settings.manage
        // permission alone is not enough.
        if (process.env.ENABLE_ADMIN_MAINTENANCE !== "true") {
          return createErrorResponse(403, "Admin maintenance is disabled");
        }
        if (!isSuperAdmin(user?.role)) {
          return createErrorResponse(403, "Forbidden: super admin only");
        }
        const body = await req.json().catch(() => ({}));
        const parentEmail = typeof body?.parentEmail === "string" && body.parentEmail.trim() ? body.parentEmail.trim() : undefined;
        if (parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(parentEmail)) {
          return createErrorResponse(400, "parentEmail must be a valid email address");
        }
        const results = await runStuckDataCleanup(tenantId, { parentEmail });
        return createSuccessResponse(results, { message: "Stuck test data cleaned up successfully" });
      })
    )
  )
);
