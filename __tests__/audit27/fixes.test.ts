// Audit 27 Dec 2026 fix-loop regression tests.
import { remarkForPercentage } from "@/lib/report/remarks";
import { formatDateValue } from "@/lib/date";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";
import { hasPermission } from "@/lib/auth/client-rbac";

describe("report-card remarks match grade", () => {
  it("27% (F) never says Excellent", () => {
    expect(remarkForPercentage(27)).not.toMatch(/Excellent/);
    expect(remarkForPercentage(27)).toMatch(/improvement/i);
  });
  it("85%+ is Excellent, mid bands differ", () => {
    expect(remarkForPercentage(90)).toMatch(/Excellent/);
    expect(remarkForPercentage(60)).toMatch(/Good/);
    expect(remarkForPercentage(null)).not.toMatch(/Excellent/);
  });
});

describe("report builder date formatting", () => {
  it("Firestore timestamp object formats, not [object Ob", () => {
    expect(formatDateValue({ _seconds: 1766793600, _nanoseconds: 0 })).toBe("2025-12-27");
    expect(formatDateValue({ seconds: 1766793600 })).toBe("2025-12-27");
  });
  it("ISO string and garbage", () => {
    expect(formatDateValue("2026-12-27T10:00:00Z")).toBe("2026-12-27");
    expect(formatDateValue({})).toBe("—");
    expect(formatDateValue(null)).toBe("—");
  });
});

describe("admin role spellings hold permissions (Student 360)", () => {
  it.each(["admin", "schoolAdmin", "superAdmin", "super_admin", "super-admin", "principal"])(
    "%s can view students",
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
      expect(hasPermission(role, "students.view" as any)).toBe(true);
    }
  );
  it("admin holds academicYear.delete and homework.update", () => {
    expect(hasPermission("admin", "academicYear.delete" as any)).toBe(true);
    expect(hasPermission("admin", "homework.update" as any)).toBe(true);
  });
  it("parent still cannot view students directory permission set beyond own scope", () => {
    expect(hasPermission("parent", "settings.manage" as any)).toBe(false);
  });
});
