/**
 * N22 — Department counts disagree between pages.
 *
 * Regression: the Dashboard resolved departments as
 * `st.department || st.professional?.department || "General"` while the
 * Departments page (StaffRepository.staffAnalytics) counted only the raw
 * top-level `s.department` and fell back to "Unassigned". A record with no
 * top-level department therefore counted as "General" on the Dashboard and
 * "Unassigned" on the Departments page (audit 26 Nov: General 9 vs 8).
 *
 * Both paths now go through the shared resolver in
 * lib/aggregations/shared-metrics.ts. These tests pin the rule and prove the
 * two counts agree on the audit fixture.
 */
import { StaffRepository } from "@/repositories/staff.repository";
import {
  resolveStaffDepartment,
  countStaffByDepartment,
} from "@/lib/aggregations/shared-metrics";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});

describe("N22 — resolveStaffDepartment (shared rule)", () => {
  test("top-level department wins", () => {
    expect(resolveStaffDepartment({ department: "Science" })).toBe("Science");
    expect(
      resolveStaffDepartment({
        department: "Science",
        professional: { department: "General" },
      })
    ).toBe("Science");
  });

  test("falls back to professional.department when top-level is missing", () => {
    expect(
      resolveStaffDepartment({ professional: { department: "Mathematics" } })
    ).toBe("Mathematics");
  });

  test("falls back to professional.department when top-level is empty", () => {
    expect(
      resolveStaffDepartment({ department: "", professional: { department: "Urdu" } })
    ).toBe("Urdu");
  });

  test("missing department resolves to General, never Unassigned", () => {
    expect(resolveStaffDepartment({})).toBe("General");
    expect(resolveStaffDepartment({ professional: {} })).toBe("General");
    expect(resolveStaffDepartment(null)).toBe("General");
    expect(resolveStaffDepartment(undefined)).toBe("General");
  });

  test("whitespace-only department resolves to General", () => {
    expect(resolveStaffDepartment({ department: "   " })).toBe("General");
    expect(
      resolveStaffDepartment({ department: "   ", professional: { department: "  " } })
    ).toBe("General");
  });

  test("trims surrounding whitespace", () => {
    expect(resolveStaffDepartment({ department: "  General  " })).toBe("General");
  });
});

describe("N22 — countStaffByDepartment agrees with the Dashboard rule", () => {
  // Audit fixture: 10 staff. Eight carry a top-level "General" department,
  // one carries it only under professional.department, one is "Science".
  // The Dashboard counted General 9; the old Departments-page rule counted
  // General 8 + Unassigned 1.
  const auditFixture = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `st-g${i + 1}`,
      department: "General",
      status: "active",
    })),
    {
      id: "st-prof-only",
      professional: { department: "General" },
      status: "active",
    },
    { id: "st-sci", department: "Science", status: "active" },
  ];

  test("counts the professional-only record as General, like the Dashboard", () => {
    expect(countStaffByDepartment(auditFixture)).toEqual({
      General: 9,
      Science: 1,
    });
  });

  test("matches the Dashboard's inline rule on the same fixture", () => {
    // The Dashboard's pre-fix rule, reproduced here as the reference.
    const dashboardRule = (st: any) =>
      (st.department || st.professional?.department || "General").trim();
    const expected: Record<string, number> = {};
    for (const st of auditFixture) {
      const dept = dashboardRule(st);
      expected[dept] = (expected[dept] || 0) + 1;
    }
    expect(countStaffByDepartment(auditFixture)).toEqual(expected);
  });

  test("the old Departments-page rule diverges on this fixture (documents the bug)", () => {
    const oldRule = (s: any) => s.department || "Unassigned";
    const oldCounts: Record<string, number> = {};
    for (const st of auditFixture) {
      const dept = oldRule(st);
      oldCounts[dept] = (oldCounts[dept] || 0) + 1;
    }
    // Old rule: General 8 + Unassigned 1 — the audit's disagreement.
    expect(oldCounts).toEqual({ General: 8, Unassigned: 1, Science: 1 });
    expect(countStaffByDepartment(auditFixture)).not.toEqual(oldCounts);
  });
});

describe("N22 — StaffRepository.staffAnalytics", () => {
  const tenantId = "test-tenant";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("byDepartment agrees with the Dashboard on the audit fixture", async () => {
    const { mockQuery } = require("@/lib/firebase-admin");
    mockQuery.get.mockResolvedValue({
      docs: [
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `st-g${i + 1}`,
          data: () => ({ tenantId, status: "active", department: "General" }),
        })),
        {
          id: "st-prof-only",
          data: () => ({
            tenantId,
            status: "active",
            professional: { department: "General" },
          }),
        },
        {
          id: "st-sci",
          data: () => ({ tenantId, status: "active", department: "Science" }),
        },
      ],
    });

    const repo = new StaffRepository();
    const analytics = await repo.staffAnalytics(tenantId);
    expect(analytics.total).toBe(10);
    expect(analytics.byDepartment).toEqual({ General: 9, Science: 1 });
    expect(analytics.byDepartment["Unassigned"]).toBeUndefined();
  });

  test("a record with no department at all counts as General", async () => {
    const { mockQuery } = require("@/lib/firebase-admin");
    mockQuery.get.mockResolvedValue({
      docs: [
        {
          id: "st-nodept",
          data: () => ({ tenantId, status: "active" }),
        },
      ],
    });

    const repo = new StaffRepository();
    const analytics = await repo.staffAnalytics(tenantId);
    expect(analytics.byDepartment).toEqual({ General: 1 });
  });
});
