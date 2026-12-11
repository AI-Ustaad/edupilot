/**
 * Item 4 (11 Dec 2026 live check) — on-leave counts disagreed.
 *
 * Staff Attendance showed On Leave 1 (approved leave covering
 * 2026-12-11) while the Dashboard Staff Overview and the staff
 * directory heading showed 0. Root cause: Staff Attendance derives
 * On Leave from approved leave RECORDS, but the Dashboard
 * (dashboard.service), the directory label and staffAnalytics
 * (staff.repository) counted the staff record's `status ===
 * "on-leave"` field — which approving a leave never sets, so the
 * teacher's status stayed "active" and those counts stayed 0.
 *
 * Every on-leave count must now derive from approved leave records
 * covering today in the tenant timezone (Asia/Karachi), intersected
 * with the status-active roster Staff Attendance lists.
 */

import {
  countStaffOnApprovedLeave,
  tenantToday,
} from "@/lib/attendance/approved-leave";
import { DashboardService } from "@/services/dashboard.service";
import { StaffRepository } from "@/repositories/staff.repository";
import type { IDashboardDataRepository } from "@/interfaces/IDashboardDataRepository";

jest.mock("@/lib/firebase-admin", () => {
  const { createInMemoryFirestore } = require("@/__tests__/utils/inmemory-firestore");
  const db = createInMemoryFirestore();
  return {
    adminDb: db,
    adminAuth: { verifyIdToken: jest.fn(), getUser: jest.fn() },
    adminStorage: {},
    dbTimestamp: "2026-12-11T00:00:00.000Z",
    __db: db,
  };
});

const TENANT_ID = "test-tenant-on-leave-item4";
const TODAY = "2026-12-11";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

// Roster mirroring the live shape: the teacher on approved leave
// today still has status "active" (approval never flips it), plus a
// status-"on-leave" record with NO leave record (the old count's
// false positive) and a terminated record.
const STAFF = [
  { id: "staff_ali", tenantId: TENANT_ID, fullName: "Teacher A", employeeId: "STF-007", designation: "Teacher", department: "Chemistry", status: "active" },
  { id: "staff_b", tenantId: TENANT_ID, fullName: "Teacher B", employeeId: "STF-002", designation: "Teacher", department: "English", status: "active" },
  { id: "staff_c", tenantId: TENANT_ID, fullName: "Teacher C", employeeId: "STF-003", designation: "Teacher", department: "Urdu", status: "on-leave" },
  { id: "staff_d", tenantId: TENANT_ID, fullName: "Teacher D", employeeId: "STF-004", designation: "Teacher", department: "Math", status: "terminated" },
];

const LEAVES = [
  // The live case: approved, covering today, keyed by staff doc id.
  { id: "leave_1", tenantId: TENANT_ID, teacherId: "staff_ali", status: "approved", startDate: TODAY, endDate: TODAY },
  // Duplicate overlapping approved leave for the same person: once.
  { id: "leave_2", tenantId: TENANT_ID, teacherId: "staff_ali", status: "approved", startDate: "2026-12-10", endDate: "2026-12-12" },
  // Pending never counts.
  { id: "leave_3", tenantId: TENANT_ID, teacherId: "staff_b", status: "pending", startDate: TODAY, endDate: TODAY },
  // Approved but not covering today never counts.
  { id: "leave_4", tenantId: TENANT_ID, teacherId: "staff_b", status: "approved", startDate: "2026-12-01", endDate: "2026-12-02" },
  // Approved for a terminated record: Staff Attendance lists
  // status-active staff only, so this must not inflate the count.
  { id: "leave_5", tenantId: TENANT_ID, teacherId: "staff_d", status: "approved", startDate: TODAY, endDate: TODAY },
  // Orphan leave (person not on the roster) never counts.
  { id: "leave_6", tenantId: TENANT_ID, teacherId: "staff_gone", status: "approved", startDate: TODAY, endDate: TODAY },
  // Another tenant's leave never counts here.
  { id: "leave_7", tenantId: "other-tenant", teacherId: "staff_b", status: "approved", startDate: TODAY, endDate: TODAY },
];

beforeAll(async () => {
  const db = getDb();
  for (const s of STAFF) await db.collection("staff").doc(s.id).set(s);
  for (const l of LEAVES) await db.collection("leave_requests").doc(l.id).set(l);
});

describe("tenantToday", () => {
  it("is the Asia/Karachi day, not the UTC day", () => {
    // 2026-12-10T20:30Z is 2026-12-11 01:30 in Karachi.
    expect(tenantToday(new Date("2026-12-10T20:30:00.000Z"))).toBe("2026-12-11");
    expect(tenantToday(new Date("2026-12-11T10:41:00.000Z"))).toBe("2026-12-11");
  });
});

describe("countStaffOnApprovedLeave", () => {
  it("counts the active teacher with an approved leave covering today, once", () => {
    expect(countStaffOnApprovedLeave(STAFF, LEAVES.filter((l) => l.tenantId === TENANT_ID), TODAY)).toBe(1);
  });

  it("does not count a status-'on-leave' record with no approved leave record", () => {
    const leaves = [{ teacherId: "staff_c", status: "approved", startDate: TODAY, endDate: TODAY }];
    expect(countStaffOnApprovedLeave(STAFF, leaves, TODAY)).toBe(0);
  });

  it("matches a legacy leave keyed by employeeId", () => {
    const leaves = [{ teacherId: "STF-002", status: "approved", startDate: TODAY, endDate: TODAY }];
    expect(countStaffOnApprovedLeave(STAFF, leaves, TODAY)).toBe(1);
  });

  it("is 0 the day after the leave ends", () => {
    expect(countStaffOnApprovedLeave(STAFF, LEAVES, "2026-12-13")).toBe(0);
  });
});

describe("item 4 surfaces agree", () => {
  it("Dashboard Staff Overview On Leave = 1 (was 0)", async () => {
    const repo = {
      getRawCollections: jest.fn().mockResolvedValue({
        students: [],
        staff: STAFF,
        fees: [],
        attendance: [],
        leaves: LEAVES.filter((l) => l.tenantId === TENANT_ID),
      }),
    } as unknown as IDashboardDataRepository;

    const data = await new DashboardService(repo).getDashboardData(TENANT_ID, TODAY);

    expect(data.staffAnalytics.onLeave).toBe(1);
    // The teacher on leave is still an active employee.
    expect(data.staffAnalytics.active).toBe(2);
  });

  it("directory heading onLeave = 1 (was 0), from the list response", async () => {
    const result = await new StaffRepository().advancedFilter(
      TENANT_ID,
      { page: 1, limit: 20 },
      TODAY
    );
    expect(result.onLeave).toBe(1);
    expect(result.active).toBe(2);
  });

  it("staffAnalytics onLeave = 1 (was 0)", async () => {
    const analytics = await new StaffRepository().staffAnalytics(TENANT_ID, TODAY);
    expect(analytics.onLeave).toBe(1);
    expect(analytics.active).toBe(2);
  });
});
