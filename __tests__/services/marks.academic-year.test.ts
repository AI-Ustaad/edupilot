// T2 regression tests: MarksService academic-year behaviour.
// - saveMark() with no academicYear defaults to the tenant's current year from
//   AcademicYearService (record, else derived) — never a hardcoded literal.
// - An explicit academicYear is normalised and preserved (legacy 2025-2026 marks
//   are not lost or rewritten).
// - listMarks() never filters by academic year unless the caller passes it.
import { MarksService } from "@/services/marks.service";
import type { IMarksRepository } from "@/interfaces/IMarksRepository";
import type { StudentRepository } from "@/repositories/student.repository";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));

const TENANT = "tenant-t2";

const student = {
  id: "st_1",
  fullName: "Test Student",
  rollNumber: 5,
  classGrade: "Class 10",
  section: "A",
  deleted: false,
};

function makeService(opts: {
  academicYearService?: any;
  store?: any[];
} = {}) {
  const store: any[] = opts.store ?? [];
  const repo: any = {
    findWithFilters: jest.fn().mockImplementation(async (_tenantId: string, filters: any) => {
      let res = store.filter((d) => !d.deleted);
      if (filters?.academicYear) {
        res = res.filter((m) => m.academicYear === filters.academicYear);
      }
      if (filters?.studentId) res = res.filter((m) => m.studentId === filters.studentId);
      return [...res];
    }),
    upsert: jest.fn().mockImplementation(async (id: string, data: any) => {
      const idx = store.findIndex((d) => d.id === id);
      if (idx >= 0) store[idx] = { ...store[idx], ...data };
      else store.push({ id, ...data });
    }),
  };
  const studentRepo: any = {
    findById: jest.fn().mockResolvedValue(student),
    batchFindByIds: jest.fn().mockResolvedValue([student]),
  };
  const service = new MarksService(
    repo as unknown as IMarksRepository,
    studentRepo as unknown as StudentRepository,
    undefined,
    undefined,
    opts.academicYearService,
  );
  return { service, repo, store };
}

function baseMark(overrides: Record<string, unknown> = {}) {
  return {
    studentId: "st_1",
    studentName: "Test Student",
    rollNumber: 5,
    classGrade: "Class 10",
    section: "A",
    term: "Final Exams",
    examType: "Final Exams",
    subject: "Mathematics",
    marksObtained: 80,
    totalMarks: 100,
    percentage: 80,
    grade: "A",
    ...overrides,
  };
}

describe("MarksService.saveMark academic year (T2)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("defaults to the tenant's current year from AcademicYearService when none is supplied", async () => {
    const academicYearService = {
      getCurrentAcademicYear: jest.fn().mockResolvedValue({
        id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", source: "record",
      }),
    };
    const { service, store } = makeService({ academicYearService });

    await service.saveMark(baseMark(), TENANT, "user_1");

    expect(store).toHaveLength(1);
    expect(store[0].academicYear).toBe("2026-2027");
    expect(academicYearService.getCurrentAcademicYear).toHaveBeenCalledWith(TENANT);
  });

  it("preserves an explicit legacy academicYear (2025-2026) unchanged", async () => {
    const academicYearService = {
      getCurrentAcademicYear: jest.fn().mockResolvedValue({ id: "ay_2", name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", source: "record" }),
    };
    const { service, store } = makeService({ academicYearService });

    await service.saveMark(baseMark({ academicYear: "2025-2026" }), TENANT, "user_1");

    expect(store[0].academicYear).toBe("2025-2026");
    expect(academicYearService.getCurrentAcademicYear).not.toHaveBeenCalled();
  });

  it("normalises a short explicit academicYear ('2026' → '2026-2027')", async () => {
    const academicYearService = {
      getCurrentAcademicYear: jest.fn().mockResolvedValue({ id: null, name: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", source: "derived" }),
    };
    const { service, store } = makeService({ academicYearService });

    await service.saveMark(baseMark({ academicYear: "2026" }), TENANT, "user_1");

    expect(store[0].academicYear).toBe("2026-2027");
  });

  it("falls back to the derived year (never a hardcoded literal) when the lookup fails", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 9));
    const academicYearService = {
      getCurrentAcademicYear: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
    };
    const { service, store } = makeService({ academicYearService });

    await service.saveMark(baseMark(), TENANT, "user_1");

    expect(store).toHaveLength(1);
    expect(store[0].academicYear).toBe("2026-2027");
  });
});

describe("MarksService.listMarks academic year (T2)", () => {
  it("does NOT filter by academic year unless the caller passes it (legacy marks are not lost)", async () => {
    const { service } = makeService({
      store: [
        { id: "m1", studentId: "st_1", academicYear: "2025-2026", term: "Final Exams", classGrade: "Class 10", section: "A", subject: "Mathematics", deleted: false },
        { id: "m2", studentId: "st_1", academicYear: "2026-2027", term: "Final Exams", classGrade: "Class 10", section: "A", subject: "English", deleted: false },
      ],
    });

    const marks = await service.listMarks(TENANT, { classGrade: "Class 10", section: "A", term: "Final Exams" });

    expect(marks.map((m) => m.id).sort()).toEqual(["m1", "m2"]);
  });

  it("passes an explicit academicYear filter through to the repository", async () => {
    const { service, repo } = makeService({
      store: [
        { id: "m1", studentId: "st_1", academicYear: "2025-2026", term: "Final Exams", deleted: false },
        { id: "m2", studentId: "st_1", academicYear: "2026-2027", term: "Final Exams", deleted: false },
      ],
    });

    const marks = await service.listMarks(TENANT, { term: "Final Exams", academicYear: "2025-2026" });

    expect(repo.findWithFilters).toHaveBeenCalledWith(TENANT, expect.objectContaining({ academicYear: "2025-2026" }));
    expect(marks.map((m) => m.id)).toEqual(["m1"]);
  });
});
