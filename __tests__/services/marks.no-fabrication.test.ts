// T1 regression tests: MarksService reads must be PURE READS.
// listMarks() / getAggregatedResults() must never invent marks, never write
// to the store, never hide real marks via term-based post-filters, and never
// rekey legacy "Science" documents on read.
// Fixtures below are supplied by the tests themselves (teacher-entered marks
// via saveMark / an in-memory store); no value here is asserted as a seed.
import { MarksService } from "@/services/marks.service";
import { normalizeTerm, canonicalizeSubject, formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import type { IMarksRepository } from "@/interfaces/IMarksRepository";
import type { StudentRepository } from "@/repositories/student.repository";

jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));

const TENANT = "tenant-t1";

function makeStore(initial: any[] = []) {
  const store: any[] = [...initial];
  const repo: any = {
    findWithFilters: jest.fn().mockImplementation(async (_tenantId: string, filters: any) => {
      let res = store.filter((d) => !d.deleted);
      if (filters?.classGrade) {
        res = res.filter((m) => formatClassLabel(m.classGrade) === formatClassLabel(filters.classGrade));
      }
      if (filters?.section) {
        res = res.filter((m) => cleanSectionName(m.section) === cleanSectionName(filters.section));
      }
      if (filters?.term) {
        res = res.filter((m) => normalizeTerm(m.term || m.examType) === normalizeTerm(filters.term));
      }
      if (filters?.subject) {
        res = res.filter((m) => canonicalizeSubject(m.subject).toLowerCase() === canonicalizeSubject(filters.subject).toLowerCase());
      }
      if (filters?.studentId) {
        res = res.filter((m) => m.studentId === filters.studentId);
      }
      return [...res];
    }),
    upsert: jest.fn().mockImplementation(async (id: string, data: any) => {
      const idx = store.findIndex((d) => d.id === id);
      if (idx >= 0) store[idx] = { ...store[idx], ...data };
      else store.push({ id, ...data });
    }),
    create: jest.fn().mockImplementation(async (data: any) => {
      store.push({ id: `doc_${store.length}`, ...data });
      return `doc_${store.length - 1}`;
    }),
  };
  return { store, repo };
}

function makeStudentRepo(students: any[] = []) {
  return {
    findAll: jest.fn().mockResolvedValue(students),
    findById: jest.fn().mockImplementation(async (id: string) => students.find((s) => s.id === id) ?? null),
    batchFindByIds: jest.fn().mockImplementation(async (_tenantId: string, ids: string[]) =>
      students.filter((s) => ids.includes(s.id)),
    ),
  };
}


function makeService(repo: object, studentRepo: object): MarksService {
  return new MarksService(
    repo as unknown as IMarksRepository,
    studentRepo as unknown as StudentRepository,
  );
}

const class10Student = {
  id: "st_103",
  fullName: "Test Student Ten",
  rollNumber: 7,
  classGrade: "Class 10",
  section: "A",
  deleted: false,
};

const class1Student = {
  id: "stu_1",
  fullName: "Test Student One",
  rollNumber: 5,
  classGrade: "Class 1",
  section: "A",
  deleted: false,
};

describe("T1 — MarksService reads are pure reads (no fabrication)", () => {
  it("(1) listMarks() Class 10-A / Final Exams with an empty store returns [] and never calls repo.upsert", async () => {
    const { repo } = makeStore([]);
    const studentRepo = makeStudentRepo([class10Student]);
    const service = makeService(repo, studentRepo);

    const marks = await service.listMarks(TENANT, { classGrade: "Class 10", section: "A", term: "Final Exams" });

    expect(marks).toEqual([]);
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it("(2) getAggregatedResults() Class 10-A / Final Exams with an empty store returns [] and never calls repo.upsert", async () => {
    const { repo } = makeStore([]);
    const studentRepo = makeStudentRepo([class10Student]);
    const service = makeService(repo, studentRepo);

    const results = await service.getAggregatedResults(TENANT, "Class 10", "A", "Final Exams");

    expect(results).toEqual([]);
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it("(3) a real 1st Term English mark entered via saveMark IS returned (not hidden)", async () => {
    const { repo } = makeStore([]);
    const studentRepo = makeStudentRepo([class1Student]);
    const service = makeService(repo, studentRepo);

    await service.saveMark(
      {
        studentId: "stu_1",
        studentName: "Test Student One",
        rollNumber: 5,
        classGrade: "Class 1",
        section: "A",
        term: "1st Term",
        examType: "1st Term",
        academicYear: "2025-2026",
        subject: "English",
        marksObtained: 72,
        totalMarks: 100,
        percentage: 72,
        grade: "B",
      },
      TENANT,
      "teacher-1",
    );

    const marks = await service.listMarks(TENANT, { classGrade: "Class 1", section: "A", term: "1st Term" });
    expect(marks).toHaveLength(1);
    expect(marks[0].subject).toBe("English");
    expect(marks[0].marksObtained).toBe(72);
  });

  it("(4) a real 2nd Term mark is returned", async () => {
    const { repo } = makeStore([]);
    const studentRepo = makeStudentRepo([class1Student]);
    const service = makeService(repo, studentRepo);

    await service.saveMark(
      {
        studentId: "stu_1",
        studentName: "Test Student One",
        rollNumber: 5,
        classGrade: "Class 1",
        section: "A",
        term: "2nd Term",
        examType: "2nd Term",
        academicYear: "2025-2026",
        subject: "Mathematics",
        marksObtained: 64,
        totalMarks: 100,
        percentage: 64,
        grade: "C",
      },
      TENANT,
      "teacher-1",
    );

    const marks = await service.listMarks(TENANT, { classGrade: "Class 1", section: "A", term: "2nd Term" });
    expect(marks).toHaveLength(1);
    expect(marks[0].subject).toBe("Mathematics");
    expect(marks[0].marksObtained).toBe(64);
  });

  it("(5) listMarks() never calls studentRepo.findAll for the sole purpose of seeding", async () => {
    const { repo } = makeStore([]);
    const studentRepo = makeStudentRepo([class10Student, class1Student]);
    const service = makeService(repo, studentRepo);

    await service.listMarks(TENANT, { classGrade: "Class 10", section: "A", term: "Final Exams" });
    await service.listMarks(TENANT, { classGrade: "Class 1", section: "A", term: "1st Term" });
    await service.getAggregatedResults(TENANT, "Class 10", "A", "Final Exams");

    expect(studentRepo.findAll).not.toHaveBeenCalled();
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it("(6) a legacy 'Science' doc is returned unchanged and no write occurs", async () => {
    const legacy = {
      id: "st_103_FinalExams_Science",
      studentId: "st_103",
      studentName: "Test Student Ten",
      rollNumber: 7,
      classGrade: "Class 10",
      section: "A",
      term: "Final Exams",
      examType: "Final Exams",
      academicYear: "2025-2026",
      subject: "Science",
      marksObtained: 71,
      totalMarks: 100,
      percentage: 71,
      grade: "B",
      deleted: false,
      createdBy: "teacher-1",
      updatedBy: "teacher-1",
    };
    const { repo } = makeStore([legacy]);
    const studentRepo = makeStudentRepo([class10Student]);
    const service = makeService(repo, studentRepo);

    const marks = await service.listMarks(TENANT, { classGrade: "Class 10", section: "A", term: "Final Exams" });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toEqual(legacy);
    expect(marks[0].subject).toBe("Science");
    expect(repo.upsert).not.toHaveBeenCalled();

    const results = await service.getAggregatedResults(TENANT, "Class 10", "A", "Final Exams");
    expect(results).toHaveLength(1);
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it("listMarks() with no filters returns exactly what is stored", async () => {
    const stored = [
      { id: "m1", studentId: "stu_1", studentName: "Test Student One", classGrade: "Class 1", section: "A", term: "1st Term", subject: "Urdu", marksObtained: 55, totalMarks: 100, deleted: false },
    ];
    const { repo } = makeStore(stored);
    const service = makeService(repo, makeStudentRepo([class1Student]));

    const marks = await service.listMarks(TENANT);
    expect(marks).toEqual(stored);
    expect(repo.upsert).not.toHaveBeenCalled();
  });
});
