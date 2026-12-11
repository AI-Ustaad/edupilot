/**
 * Item 6 (11 Dec 2026 live check) — staff-count ambiguity.
 *
 * The directory listed 10 names while billing (9/10 seats) and
 * payroll (9 staff) counted 9: the extra row is the admin account's
 * staff record, excluded from billing/payroll by the seat rule
 * (counted roster record, not terminated), with nothing on the
 * directory saying so.
 *
 * The counting rule must NOT change — billing keeps counting exactly
 * who it counted, including an ACTIVE admin. The fix is labelling:
 * an admin/super-admin record that does not count for a seat is
 * marked "Admin — not counted in staff seats", and the directory
 * response carries seatCount/adminNotCounted so the heading reads
 * "9 staff members (…) + 1 admin not counted in staff seats" over
 * the 10 visible rows.
 */

import {
  isAdminAccountStaffRecord,
  isAdminNotCountedInStaffSeats,
  isCountedForStaffSeat,
} from "@/lib/aggregations/shared-metrics";
import { StaffRepository } from "@/repositories/staff.repository";
import { readFileSync } from "fs";
import { join } from "path";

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

const TENANT_ID = "test-tenant-staff-count-item6";

function getDb(): any {
  const { __db } = require("@/lib/firebase-admin");
  return __db;
}

beforeAll(async () => {
  const db = getDb();
  // 9 counted staff, as billing/payroll see the tenant.
  for (let i = 1; i <= 9; i++) {
    await db.collection("staff").doc(`staff_${i}`).set({
      id: `staff_${i}`,
      tenantId: TENANT_ID,
      fullName: `Staff ${i}`,
      role: "Teacher",
      designation: "Teacher",
      department: "General",
      status: "active",
    });
  }
  // The 10th visible name: the admin account record, not counted
  // for a seat (terminated), so billing/payroll read 9.
  await db.collection("staff").doc("staff_admin").set({
    id: "staff_admin",
    tenantId: TENANT_ID,
    fullName: "Admin Account",
    role: "admin",
    designation: "Admin",
    department: "Administration",
    status: "terminated",
  });
});

describe("counting rule (unchanged from billing/payroll)", () => {
  it("an active admin still counts for a seat — billing is not changed", () => {
    const activeAdmin = { role: "admin", designation: "Admin", status: "active" };
    expect(isAdminAccountStaffRecord(activeAdmin)).toBe(true);
    expect(isCountedForStaffSeat(activeAdmin)).toBe(true);
    expect(isAdminNotCountedInStaffSeats(activeAdmin)).toBe(false);
  });

  it("super-admin spellings are admin account records", () => {
    for (const role of ["superAdmin", "super_admin", "super-admin", "schoolAdmin"]) {
      expect(isAdminAccountStaffRecord({ role, status: "terminated" })).toBe(true);
      expect(isAdminNotCountedInStaffSeats({ role, status: "terminated" })).toBe(true);
    }
    expect(
      isAdminNotCountedInStaffSeats({ professional: { designation: "Admin" }, status: "terminated" })
    ).toBe(true);
  });

  it("a terminated teacher is not seat-counted but is not labelled admin", () => {
    const teacher = { role: "Teacher", designation: "Teacher", status: "terminated" };
    expect(isCountedForStaffSeat(teacher)).toBe(false);
    expect(isAdminNotCountedInStaffSeats(teacher)).toBe(false);
  });

  it("an Administrative-category teacher is not an admin account record", () => {
    const clerk = { designation: "Clerk", category: "Administrative", status: "active" };
    expect(isAdminAccountStaffRecord(clerk)).toBe(false);
    expect(isCountedForStaffSeat(clerk)).toBe(true);
  });

  it("deleted/archived records never count for a seat", () => {
    expect(isCountedForStaffSeat({ status: "active", deleted: true })).toBe(false);
    expect(isCountedForStaffSeat({ status: "active", deletedAt: "2026-12-01T00:00:00.000Z" })).toBe(false);
  });
});

describe("directory response arithmetic", () => {
  it("10 rows = 9 seat-counted + 1 admin not counted, matching billing", async () => {
    const repo = new StaffRepository();
    const result = await repo.advancedFilter(TENANT_ID, { page: 1, limit: 20 });

    expect(result.total).toBe(10);
    expect(result.data).toHaveLength(10);
    expect(result.seatCount).toBe(9);
    expect(result.adminNotCounted).toBe(1);
    expect(result.active).toBe(9);
    // Heading + labelled rows now add up to the visible list.
    expect((result.seatCount ?? 0) + (result.adminNotCounted ?? 0)).toBe(result.total);

    // Billing's own count is untouched and agrees with seatCount.
    expect(await repo.countNonTerminated(TENANT_ID)).toBe(9);
    expect(result.seatCount).toBe(await repo.countNonTerminated(TENANT_ID));

    const adminRow = result.data.find((s: any) => s.id === "staff_admin");
    expect(adminRow).toBeDefined();
    expect(isAdminNotCountedInStaffSeats(adminRow)).toBe(true);
  });
});

describe("directory UI labelling", () => {
  it("row label and heading arithmetic are rendered from the seat counts", () => {
    const page = readFileSync(
      join(process.cwd(), "app/(protected)/staff/page.tsx"),
      "utf8"
    );
    expect(page).toContain("Admin — not counted in staff seats");
    expect(page).toContain("admin not counted in staff seats");
    expect(page).toContain("isAdminNotCountedInStaffSeats(s)");
    expect(page).toContain("result?.seatCount");
  });
});
