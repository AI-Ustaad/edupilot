// T11: /api/v1/attendance/staff talks to StaffAttendanceRepository, never
// to Firestore directly. The repository is mocked; the route's shaping of
// the HTTP payload (date default, staffId fallback, input-count response)
// is asserted here.
const mockFindByTenantAndDate = jest.fn();
const mockSaveBatch = jest.fn();

jest.mock("@/route-helpers", () => ({
  withErrorHandler: (handler: any) => handler,
  withAuth: (handler: any) => handler,
  withTenant: (handler: any) => handler,
}));

jest.mock("@/repositories/staff-attendance.repository", () => ({
  StaffAttendanceRepository: jest.fn().mockImplementation(() => ({
    findByTenantAndDate: mockFindByTenantAndDate,
    saveBatch: mockSaveBatch,
  })),
}));

import { GET, POST } from "@/app/api/v1/attendance/staff/route";

const CTX = { tenantId: "tenant-1", user: { uid: "admin-1" } } as any;

describe("T11: staff attendance route uses the repository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveBatch.mockResolvedValue(undefined);
  });

  it("GET returns the repository records for the requested date", async () => {
    const records = [{ id: "s1_2026-12-09", staffId: "s1", status: "present" }];
    mockFindByTenantAndDate.mockResolvedValue(records);

    const res = await GET(
      new Request("http://localhost/api/v1/attendance/staff?date=2026-12-09"),
      CTX
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(mockFindByTenantAndDate).toHaveBeenCalledWith("tenant-1", "2026-12-09");
    expect(json.data).toEqual(records);
  });

  it("POST passes shaped records to saveBatch and reports the input count", async () => {
    const req = new Request("http://localhost/api/v1/attendance/staff", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-12-09",
        records: [
          { staffId: "s1", staffName: "A", status: "Present" },
          { id: "s2", name: "B", status: "ABSENT", remarks: "sick" },
          { staffName: "NoId" },
        ],
      }),
    });

    const res = await POST(req, CTX);
    const json = await res.json();

    expect(res.status).toBe(201);
    // Records without a staffId are skipped by the route, as before.
    expect(mockSaveBatch).toHaveBeenCalledWith(
      "tenant-1",
      [
        { staffId: "s1", staffName: "A", date: "2026-12-09", status: "present", remarks: "", createdAt: undefined },
        { staffId: "s2", staffName: "B", date: "2026-12-09", status: "absent", remarks: "sick", createdAt: undefined },
      ],
      "admin-1"
    );
    // The response count is the input count (3), matching pre-T11 behaviour.
    expect(json.data.count).toBe(3);
  });

  it("POST with no records returns 400 and never calls the repository", async () => {
    const req = new Request("http://localhost/api/v1/attendance/staff", {
      method: "POST",
      body: JSON.stringify({ date: "2026-12-09", records: [] }),
    });
    const res = await POST(req, CTX);
    expect(res.status).toBe(400);
    expect(mockSaveBatch).not.toHaveBeenCalled();
  });
});
