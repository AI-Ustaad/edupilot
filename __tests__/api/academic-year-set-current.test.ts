// Batch 2 item A — POST /api/v1/academic-year/[id]/set-current.
// Live: both years badged Current and no Set Current control existed,
// so dual-Current data could not be corrected in the UI. The endpoint
// is gated on academicYear.update (admin-only; the role now actually
// holds academicYear.* — previously no role did, so even creation
// 403'd for admin). Tenant isolation + audit live in the service.
import { readFileSync } from "fs";
import { join } from "path";
import { POST } from "@/app/api/v1/academic-year/[id]/set-current/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { AcademicYearService } from "@/services/academic-year.service";
import { ROLE_PERMISSIONS } from "@/lib/auth/roles";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/services/academic-year.service", () => ({
  AcademicYearService: jest.fn(),
}));

const mockService = { setCurrent: jest.fn() };

function session(role: string) {
  (getSessionUser as jest.Mock).mockResolvedValue({
    uid: "user-1",
    email: "user@school.test",
    role,
    tenantId: "tenant-1",
  });
}

const req = () =>
  new Request("http://localhost/api/v1/academic-year/ay_2/set-current", { method: "POST" });

describe("POST /api/v1/academic-year/[id]/set-current", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (AcademicYearService as jest.Mock).mockImplementation(() => mockService);
    mockService.setCurrent.mockResolvedValue({ id: "ay_2", name: "2026-2027" });
  });

  it("admin sets the current year for their tenant (200)", async () => {
    session("admin");
    const res = await POST(req() as any, { params: { id: "ay_2" } } as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({ id: "ay_2", name: "2026-2027" });
    expect(mockService.setCurrent).toHaveBeenCalledWith("ay_2", "tenant-1", "user-1");
  });

  it.each(["parent", "teacher", "student"])("%s is forbidden (403) and nothing is written", async (role) => {
    session(role);
    const res = await POST(req() as any, { params: { id: "ay_2" } } as any);
    expect(res.status).toBe(403);
    expect(mockService.setCurrent).not.toHaveBeenCalled();
  });

  it("admin actually holds the academicYear permissions the routes gate on", () => {
    expect(ROLE_PERMISSIONS.admin).toEqual(
      expect.arrayContaining(["academicYear.create", "academicYear.update"])
    );
    for (const role of ["teacher", "parent", "student", "accountant"]) {
      expect(ROLE_PERMISSIONS[role]).not.toContain("academicYear.update");
    }
  });
});

describe("Academic Year page Set Current wiring", () => {
  const page = readFileSync(
    join(process.cwd(), "app/(protected)/admin/academic-year/page.tsx"),
    "utf8"
  );
  const hooks = readFileSync(join(process.cwd(), "hooks/useAdmin.ts"), "utf8");

  it("renders a Set Current action with a confirmation dialog", () => {
    expect(page).toContain("Set Current");
    expect(page).toContain("Set current academic year?");
    expect(page).toContain("setPendingCurrent(year)");
    // Dual-Current rows must also offer the action (choosing one
    // unsets the other); only the sole current row hides it.
    expect(page).toContain("!(year.isCurrent && currentCount === 1)");
  });

  it("mutation posts to the set-current endpoint and refreshes list + current year", () => {
    expect(hooks).toContain("/set-current");
    expect(hooks).toContain('queryKey: ["academicYears", tenantId]');
    expect(hooks).toContain('queryKey: ["currentAcademicYear", tenantId]');
  });
});
