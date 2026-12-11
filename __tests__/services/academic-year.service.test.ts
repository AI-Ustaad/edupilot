// T2 regression tests: AcademicYearService — one source of truth.
// findAll() must return the tenant's real records only (no injection, no override).
// getCurrentAcademicYear() prefers the stored isCurrent record ("record"), else
// derives from today's date ("derived") WITHOUT writing anything.
import { AcademicYearService } from "@/services/academic-year.service";

const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";

function makeRepo(overrides: Record<string, unknown> = {}) {
  return {
    findAllByTenant: jest.fn().mockResolvedValue([]),
    findCurrent: jest.fn().mockResolvedValue(null),
    createIfAbsentByName: jest.fn().mockResolvedValue("ay_new"),
    create: jest.fn().mockResolvedValue("ay_new"),
    setCurrent: jest.fn().mockResolvedValue(undefined),
    findById: jest.fn().mockResolvedValue(null),
    ...overrides,
  } as any;
}

describe("AcademicYearService.findAll (T2: no injection / no override)", () => {
  it("returns stored records exactly as stored — no injected 2026-2027, no status rewrite", async () => {
    const stored = [
      { id: "ay_1", name: "2025-2026", startDate: "2025-04-01", endDate: "2026-03-31", isCurrent: true, tenantId: TENANT_A },
      { id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: false, tenantId: TENANT_A },
    ];
    const repo = makeRepo({ findAllByTenant: jest.fn().mockResolvedValue(stored) });
    const service = new AcademicYearService(repo);

    const years = await service.findAll(TENANT_A);

    expect(years).toHaveLength(2);
    expect(years.find((y) => y.name === "2025-2026")?.isCurrent).toBe(true);
    expect(years.find((y) => y.name === "2026-2027")?.isCurrent).toBe(false);
    expect((years.find((y) => y.name === "2025-2026") as any)?.status).toBeUndefined();
    expect(repo.createIfAbsentByName).not.toHaveBeenCalled();
  });

  it("returns [] for a tenant with no records and writes nothing", async () => {
    const repo = makeRepo();
    const service = new AcademicYearService(repo);

    const years = await service.findAll(TENANT_A);

    expect(years).toEqual([]);
    expect(repo.createIfAbsentByName).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("sorts current first, then startDate desc", async () => {
    const repo = makeRepo({
      findAllByTenant: jest.fn().mockResolvedValue([
        { id: "ay_old", name: "2024-2025", startDate: "2024-04-01", endDate: "2025-03-31", isCurrent: false, tenantId: TENANT_A },
        { id: "ay_cur", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true, tenantId: TENANT_A },
        { id: "ay_mid", name: "2025-2026", startDate: "2025-04-01", endDate: "2026-03-31", isCurrent: false, tenantId: TENANT_A },
      ]),
    });
    const service = new AcademicYearService(repo);

    const years = await service.findAll(TENANT_A);

    expect(years.map((y) => y.name)).toEqual(["2026-2027", "2025-2026", "2024-2025"]);
  });
});

describe("AcademicYearService.getCurrentAcademicYear", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("uses the stored current record (source 'record')", async () => {
    const record = { id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true, tenantId: TENANT_A };
    const repo = makeRepo({ findCurrent: jest.fn().mockResolvedValue(record) });
    const service = new AcademicYearService(repo);

    const current = await service.getCurrentAcademicYear(TENANT_A);

    expect(current).toEqual({ id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", source: "record" });
    expect(repo.createIfAbsentByName).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("derives from today (source 'derived', id null) when no current record exists — and writes nothing", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 9));
    const repo = makeRepo();
    const service = new AcademicYearService(repo);

    const current = await service.getCurrentAcademicYear(TENANT_A);

    expect(current).toEqual({ id: null, name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", source: "derived" });
    expect(repo.createIfAbsentByName).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("derives Jan–Mar dates into the previous April's session", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2027, 0, 15));
    const service = new AcademicYearService(makeRepo());

    const current = await service.getCurrentAcademicYear(TENANT_A);

    expect(current.name).toBe("2026-2027");
    expect(current.source).toBe("derived");
  });

  it("falls back to findAllByTenant when the repository has no findCurrent", async () => {
    const repo: any = {
      findAllByTenant: jest.fn().mockResolvedValue([
        { id: "ay_1", name: "2025-2026", startDate: "2025-04-01", endDate: "2026-03-31", isCurrent: true, tenantId: TENANT_A },
      ]),
    };
    const service = new AcademicYearService(repo);

    const current = await service.getCurrentAcademicYear(TENANT_A);

    expect(current.name).toBe("2025-2026");
    expect(current.source).toBe("record");
  });

  it("two tenants with different current years each get their own value", async () => {
    const repo = makeRepo({
      findCurrent: jest.fn().mockImplementation(async (tenantId: string) =>
        tenantId === TENANT_A
          ? { id: "ay_a", name: "2024-2025", startDate: "2024-04-01", endDate: "2025-03-31", isCurrent: true, tenantId: TENANT_A }
          : { id: "ay_b", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true, tenantId: TENANT_B }
      ),
    });
    const service = new AcademicYearService(repo);

    const [a, b] = await Promise.all([
      service.getCurrentAcademicYear(TENANT_A),
      service.getCurrentAcademicYear(TENANT_B),
    ]);

    expect(a.name).toBe("2024-2025");
    expect(a.source).toBe("record");
    expect(b.name).toBe("2026-2027");
    expect(b.source).toBe("record");
  });
});

describe("AcademicYearService dual-current + create (Item 1)", () => {
  it("fallback findCurrent picks the latest startDate when two years are current", async () => {
    const repo: any = {
      findAllByTenant: jest.fn().mockResolvedValue([
        { id: "ay_1", name: "2025-2026", startDate: "2025-04-01", endDate: "2026-03-31", isCurrent: true, tenantId: TENANT_A },
        { id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true, tenantId: TENANT_A },
        { id: "ay_3", name: "2027-2028", startDate: "2027-04-01", endDate: "2028-03-31", isCurrent: false, tenantId: TENANT_A },
      ]),
    };
    const service = new AcademicYearService(repo);

    const current = await service.findCurrent(TENANT_A);

    expect(current?.id).toBe("ay_2");
    expect(current?.name).toBe("2026-2027");
  });

  it("create with isCurrent=true delegates once to the repository (atomic single-current there)", async () => {
    const repo = makeRepo({ create: jest.fn().mockResolvedValue("ay_new") });
    const service = new AcademicYearService(repo);
    const data = { name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true, tenantId: TENANT_A };

    const id = await service.create(data as any, TENANT_A, "user-1");

    expect(id).toBe("ay_new");
    expect(repo.create).toHaveBeenCalledTimes(1);
    expect(repo.create).toHaveBeenCalledWith(data, TENANT_A);
    // No unset-all/set-current dance around the create: that sequence
    // left the tenant with no current year if the create failed.
    expect(repo.setCurrent).not.toHaveBeenCalled();
  });
});
