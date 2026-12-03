// Syllabus GET route — class filter param (26 Nov audit follow-up).
//
// hooks/useSyllabus.ts sends `params: { classGrade }`, but the route used
// to read only searchParams.get("class"), so the filter was silently
// ignored and class-filtered pages (Study Center, Syllabus page) listed
// every class's materials. These tests prove a classGrade-filtered GET
// returns only that class's materials, and that the legacy `class` param
// still works as a fallback.
import { GET } from "@/app/api/v1/syllabus/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { tenantResolver } from "@/services/tenant.resolver";

// The route instantiates `new SyllabusService()` at import time, so the
// mock instance has to exist before the route module loads: the factory
// below builds it and stashes the spy on globalThis for the tests.
jest.mock("@/services/syllabus.service", () => {
  const findWithFilters = jest.fn();
  (globalThis as any).__mockSyllabusFindWithFilters = findWithFilters;
  return { SyllabusService: jest.fn(() => ({ findWithFilters })) };
});
jest.mock("@/lib/auth/auth-server");
jest.mock("@/services/tenant.resolver");

const mockFindWithFilters: jest.Mock = (globalThis as any)
  .__mockSyllabusFindWithFilters;

const ALL_MATERIALS = [
  { id: "s1", title: "Class 1 — English reader", classGrade: "Class 1", subject: "English" },
  { id: "s2", title: "Class 1 — Maths workbook", classGrade: "Class 1", subject: "Maths" },
  { id: "s3", title: "Class 2 — English reader", classGrade: "Class 2", subject: "English" },
];

describe("GET /api/v1/syllabus — classGrade filter", () => {
  const tenantId = "tenant-1";

  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "admin-1",
      email: "admin@example.com",
      role: "admin",
      tenantId,
    });
    (tenantResolver.resolve as jest.Mock).mockResolvedValue({
      tenantId,
      source: "user",
    });
    // Mirror the real repository behaviour: apply whatever filters the
    // route actually passes, so a dropped filter shows up as unfiltered
    // rows in the response instead of a tautological mock.
    mockFindWithFilters.mockImplementation(
      async (_tenant: string, filters?: { classGrade?: string; subject?: string }) =>
        ALL_MATERIALS.filter(
          (m) =>
            (!filters?.classGrade || m.classGrade === filters.classGrade) &&
            (!filters?.subject || m.subject === filters.subject)
        )
    );
  });

  async function getSyllabus(query: string) {
    const req = new Request(`http://localhost/api/v1/syllabus${query}`);
    const res = await GET(req as any, {} as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    return body.data;
  }

  test("classGrade param filters to only that class's materials", async () => {
    const data = await getSyllabus("?classGrade=Class%201");

    expect(mockFindWithFilters).toHaveBeenCalledWith(tenantId, {
      classGrade: "Class 1",
      subject: undefined,
    });
    expect(data.map((m: any) => m.id)).toEqual(["s1", "s2"]);
    expect(data.every((m: any) => m.classGrade === "Class 1")).toBe(true);
  });

  test("classGrade combines with the subject filter", async () => {
    const data = await getSyllabus("?classGrade=Class%201&subject=English");

    expect(mockFindWithFilters).toHaveBeenCalledWith(tenantId, {
      classGrade: "Class 1",
      subject: "English",
    });
    expect(data.map((m: any) => m.id)).toEqual(["s1"]);
  });

  test("legacy class param still works as a fallback", async () => {
    const data = await getSyllabus("?class=Class%202");

    expect(mockFindWithFilters).toHaveBeenCalledWith(tenantId, {
      classGrade: "Class 2",
      subject: undefined,
    });
    expect(data.map((m: any) => m.id)).toEqual(["s3"]);
  });

  test("classGrade wins when both params are sent", async () => {
    const data = await getSyllabus("?classGrade=Class%201&class=Class%202");

    expect(mockFindWithFilters).toHaveBeenCalledWith(tenantId, {
      classGrade: "Class 1",
      subject: undefined,
    });
    expect(data.map((m: any) => m.id)).toEqual(["s1", "s2"]);
  });

  test("no filter returns all materials", async () => {
    const data = await getSyllabus("");

    expect(mockFindWithFilters).toHaveBeenCalledWith(tenantId, {
      classGrade: undefined,
      subject: undefined,
    });
    expect(data.map((m: any) => m.id)).toEqual(["s1", "s2", "s3"]);
  });
});
