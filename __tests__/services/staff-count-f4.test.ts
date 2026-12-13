/**
 * F4 — Dashboard / Analytics showed Total Staff 10 while the staff
 * directory showed 9 (live 9 Dec 2026; TEST-P29 hard-deleted 5 Dec).
 *
 * Two defects, both pinned here:
 *
 * 1. Divergent counting rules. The Dashboard counted `!deleted` only,
 * `BaseRepository.count()` counted everything (no deleted filter), and
 * the directory / staffAnalytics counted everything via findAll. A
 * bulk-soft-deleted record (deleted: true) therefore inflated the
 * directory, staffAnalytics and rebuildStats over the Dashboard, while
 * an archived record (deletedAt set, no `deleted` flag — archive() and
 * BaseRepository.softDelete() mark removals this way) inflated the
 * Dashboard over the true roster. All paths must now use the one rule
 * in `isCountedStaffRecord`.
 *
 * 2. Invented fallbacks. `services/analytics.service.ts` fell back to
 * a hardcoded 10 staff (50 students) and the Analytics page to
 * `?? 10` / `?? 50` whenever the payload came back empty — the exact
 * figures seen live. A count that cannot be computed is honestly 0.
 *
 * Fixture mirrors the live roster shape: 9 real staff (one of them
 * terminated — status must NOT exclude a record from the total), one
 * bulk-soft-deleted record and one archived record. The correct total
 * on every surface is 9. On pre-fix code the Dashboard and Analytics
 * report 10 (archived record counted) and the directory /
 * staffAnalytics report 11 (both removed records counted).
 */

import { isCountedStaffRecord } from "@/lib/aggregations/shared-metrics";
import { DashboardService } from "@/services/dashboard.service";
import { AnalyticsService } from "@/services/analytics.service";
import { StaffRepository } from "@/repositories/staff.repository";
import type { IDashboardDataRepository } from "@/interfaces/IDashboardDataRepository";

jest.mock("@/lib/firebase-admin", () => {
  const { createInMemoryFirestore } = require("@/__tests__/utils/inmemory-firestore");
  const db = createInMemoryFirestore();
  return {
    adminDb: db,
    adminAuth: { verifyIdToken: jest.fn(), getUser: jest.fn() },
    adminStorage: {},
    dbTimestamp: "2024-01-01T00:00:00.000Z",
    __db: db,
  };
});

const TENANT_ID = "test-tenant-staff-count-f4";
const TODAY = "2026-12-09";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

async function seedStaff(): Promise<void> {
  const db = getDb();
  // 9 real staff — staff_9 is terminated; status must not exclude a
  // record from the Total Staff count.
  for (let i = 1; i <= 9; i++) {
    await db.collection("staff").doc(`staff_${i}`).set({
      id: `staff_${i}`,
      tenantId: TENANT_ID,
      fullName: `Staff ${i}`,
      role: "Teacher",
      designation: "Teacher",
      department: "General",
      status: i === 9 ? "terminated" : "active",
    });
  }
  // Bulk-soft-deleted record (StaffRepository.bulkDelete): stays in the
  // collection with deleted: true.
  await db.collection("staff").doc("staff_deleted").set({
    id: "staff_deleted",
    tenantId: TENANT_ID,
    fullName: "Bulk Deleted",
    role: "Teacher",
    designation: "Teacher",
    department: "General",
    status: "archived",
    deleted: true,
    deletedAt: "2026-12-05T00:00:00.000Z",
  });
  // Archived record (StaffRepository.archive): deletedAt set, no
  // `deleted` flag — the old Dashboard `!deleted` check counted it.
  await db.collection("staff").doc("staff_archived").set({
    id: "staff_archived",
    tenantId: TENANT_ID,
    fullName: "Archived Staff",
    role: "Teacher",
    designation: "Teacher",
    department: "General",
    status: "archived",
    deletedAt: "2026-12-05T00:00:00.000Z",
  });
}

beforeAll(async () => {
  await seedStaff();
});

describe("F4: one staff-count rule (isCountedStaffRecord)", () => {
  it("counts real roster records, not deleted / archived / soft-deleted ones", () => {
    expect(isCountedStaffRecord({ fullName: "A", status: "active" })).toBe(true);
    expect(isCountedStaffRecord({ fullName: "T", status: "terminated" })).toBe(true);
    expect(isCountedStaffRecord({ fullName: "L", status: "on-leave" })).toBe(true);
    expect(isCountedStaffRecord({ deleted: true })).toBe(false);
    expect(isCountedStaffRecord({ deletedAt: "2026-12-05T00:00:00.000Z" })).toBe(false);
    expect(isCountedStaffRecord({ deleted: true, deletedAt: "2026-12-05T00:00:00.000Z" })).toBe(false);
    expect(isCountedStaffRecord(null)).toBe(false);
    expect(isCountedStaffRecord(undefined)).toBe(false);
  });

  it("Dashboard counts 9 (not 10): archived record excluded", async () => {
    const getRawCollections = jest.fn().mockResolvedValue({
      students: [],
      staff: [
        ...Array.from({ length: 9 }, (_, i) => ({
          id: `staff_${i + 1}`,
          fullName: `Staff ${i + 1}`,
          status: i === 8 ? "terminated" : "active",
          designation: "Teacher",
          department: "General",
        })),
        { id: "staff_deleted", fullName: "Bulk Deleted", status: "archived", deleted: true, deletedAt: "2026-12-05T00:00:00.000Z" },
        { id: "staff_archived", fullName: "Archived Staff", status: "archived", deletedAt: "2026-12-05T00:00:00.000Z" },
      ],
      fees: [],
      attendance: [],
    });
    const repo = { getRawCollections } as unknown as IDashboardDataRepository;

    const data = await new DashboardService(repo).getDashboardData(TENANT_ID, TODAY);

    expect(data.staff).toBe(9);
    expect(data.staffAnalytics.total).toBe(9);
    // The archived record must not leak into the Active bucket either.
    expect(data.staffAnalytics.active).toBe(8);
    expect(data.staffAnalytics.terminated).toBe(1);
  });

  it("StaffRepository.staffAnalytics counts 9 (not 11)", async () => {
    const analytics = await new StaffRepository().staffAnalytics(TENANT_ID);
    expect(analytics.total).toBe(9);
    expect(analytics.active).toBe(8);
    expect(analytics.terminated).toBe(1);
    expect(analytics.byDepartment.General).toBe(9);
  });

  it("StaffRepository.advancedFilter directory total is 9 (not 11)", async () => {
    const result = await new StaffRepository().advancedFilter(TENANT_ID, { page: 1, limit: 20 });
    expect(result.total).toBe(9);
    expect(result.data).toHaveLength(9);
    expect(result.data.map((s: any) => s.id)).not.toContain("staff_deleted");
    expect(result.data.map((s: any) => s.id)).not.toContain("staff_archived");
  });

  it("StaffRepository.countActive counts 9", async () => {
    expect(await new StaffRepository().countActive(TENANT_ID)).toBe(9);
  });

  it("advancedFilter label counts come from the same set as the rows (11 Dec 2026 staff-label defect)", async () => {
    // Live: after the TEST-010 delete the directory showed 9 rows under a
    // "(10 active, 0 on leave)" sub-heading — the label read a separate
    // analytics query that lagged the list. The list response now carries
    // active/onLeave computed from the SAME filtered set as total/data.
    const repo = new StaffRepository();
    const result = await repo.advancedFilter(TENANT_ID, { page: 1, limit: 20 });
    expect(result.active).toBe(8);
    expect(result.onLeave).toBe(0);
    // Agrees with the analytics surface on the same roster.
    const analytics = await repo.staffAnalytics(TENANT_ID);
    expect(result.active).toBe(analytics.active);
    expect(result.onLeave).toBe(analytics.onLeave);

    // Under a filter, the label tracks the filtered rows, never the
    // unfiltered roster.
    const terminated = await repo.advancedFilter(TENANT_ID, { page: 1, limit: 20, status: "terminated" });
    expect(terminated.total).toBe(1);
    expect(terminated.active).toBe(0);
    expect(terminated.onLeave).toBe(0);
  });

  it("Analytics agrees with the Dashboard: staff 9, totalStaff 9", async () => {
    const analytics = await new AnalyticsService().getTenantAnalytics(TENANT_ID);
    expect(analytics.staff).toBe(9);
    expect(analytics.totalStaff).toBe(9);
    expect(analytics.activeUsers).toBe(0); // honest: not tracked, never students+staff
  });
});
