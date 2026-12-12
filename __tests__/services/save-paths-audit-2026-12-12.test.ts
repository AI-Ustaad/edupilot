// 12 Dec 2026 full audit — PARTIAL save-paths that were read-only
// not-tested live. These tests prove each save path at service level
// with mocked repositories (no production writes): lesson plan create,
// homework create, bus add, book create/update, leave create, add staff,
// report-comment add. Covered-elsewhere paths (edit student, collect
// fee, marks, skills, behavior, settings, promote, OCR, AI timetable,
// report builder, video lecture, syllabus, parent password) already have
// service tests — see audit report.
import { LessonPlanService } from "@/services/lesson-plan.service";
import { HomeworkService } from "@/services/homework.service";
import { BusService } from "@/services/bus.service";
import { BookService } from "@/services/book.service";
import { LeaveService } from "@/services/leave.service";
import { StaffService } from "@/services/StaffService";
import { StudentService } from "@/services/StudentService";

const mockAuditLog = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
jest.mock("@/lib/cache", () => ({
  invalidateCache: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("@/lib/events", () => ({
  eventBus: { publish: jest.fn().mockResolvedValue(undefined) },
}));

const TENANT = "test-tenant";
const USER = "admin-1";

beforeEach(() => {
  jest.clearAllMocks();
  mockAuditLog.mockResolvedValue(undefined);
});

describe("LessonPlanService.createLessonPlan", () => {
  const valid = {
    date: "2026-12-14",
    classGrade: "Class 1",
    subject: "English",
    topic: "TEST — Audit Lesson Plan",
    objective: "Read three-letter words",
  };

  it("persists the plan and logs lesson_plan.created", async () => {
    const repo: any = {
      create: jest.fn().mockResolvedValue("plan-1"),
      findById: jest.fn().mockResolvedValue({ id: "plan-1", ...valid, tenantId: TENANT }),
    };
    const service = new LessonPlanService(repo);
    const plan = await service.createLessonPlan(valid, TENANT, USER);

    expect(plan.id).toBe("plan-1");
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: valid.topic,
        classGrade: "Class 1",
        className: "Class 1",
        subject: "English",
        tenantId: TENANT,
        createdBy: USER,
      }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "lesson_plan.created", entityId: "plan-1" })
    );
  });

  it("rejects a missing topic and saves nothing", async () => {
    const repo: any = { create: jest.fn(), findById: jest.fn() };
    const service = new LessonPlanService(repo);
    await expect(
      service.createLessonPlan({ ...valid, topic: "" }, TENANT, USER)
    ).rejects.toThrow("Validation failed");
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe("HomeworkService.createHomework", () => {
  const valid = {
    title: "TEST — Audit Homework",
    description: "Read page 12 and write five words",
    classGrade: "Class 1",
    section: "A",
    subject: "English",
    dueDate: "2026-12-15",
  };

  it("persists the homework and logs homework.created", async () => {
    const repo: any = {
      create: jest.fn().mockResolvedValue("hw-1"),
      findById: jest.fn().mockResolvedValue({ id: "hw-1", ...valid, tenantId: TENANT }),
    };
    const service = new HomeworkService(repo);
    const record = await service.createHomework(valid, TENANT, USER);

    expect(record.id).toBe("hw-1");
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: valid.title, tenantId: TENANT, createdBy: USER }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "homework.created", entityId: "hw-1" })
    );
  });

  it("rejects a too-short description and saves nothing", async () => {
    const repo: any = { create: jest.fn(), findById: jest.fn() };
    const service = new HomeworkService(repo);
    await expect(
      service.createHomework({ ...valid, description: "hi" }, TENANT, USER)
    ).rejects.toThrow("Validation failed");
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe("BusService.create", () => {
  it("persists the bus and logs bus.created", async () => {
    const repo: any = {
      create: jest.fn().mockResolvedValue("bus-1"),
      findById: jest.fn().mockResolvedValue({
        id: "bus-1",
        busNumber: "TEST-01",
        route: "Main Road",
        tenantId: TENANT,
      }),
    };
    const service = new BusService(repo);
    const bus = await service.create(
      { busNumber: "TEST-01", route: "Main Road", capacity: 40 },
      TENANT,
      USER
    );

    expect(bus.id).toBe("bus-1");
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ busNumber: "TEST-01", route: "Main Road", tenantId: TENANT }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "bus.created", entityId: "bus-1" })
    );
  });

  it("rejects a missing route and saves nothing", async () => {
    const repo: any = { create: jest.fn(), findById: jest.fn() };
    const service = new BusService(repo);
    await expect(service.create({ busNumber: "TEST-01" }, TENANT, USER)).rejects.toThrow(
      "Validation failed"
    );
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe("BookService.createBook / updateBook", () => {
  it("persists the book and logs book.created", async () => {
    const repo: any = {
      create: jest.fn().mockResolvedValue("book-1"),
      findById: jest.fn().mockResolvedValue({
        id: "book-1",
        title: "TEST — Audit Book",
        tenantId: TENANT,
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const service = new BookService(repo);
    const book = await service.createBook(
      { title: "TEST — Audit Book", author: "QA Auditor", totalCopies: 3 },
      TENANT
    );

    expect(book.id).toBe("book-1");
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "TEST — Audit Book", tenantId: TENANT }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "book.created", entityId: "book-1" })
    );

    await service.updateBook("book-1", { totalCopies: 5 }, TENANT, USER);
    expect(repo.update).toHaveBeenCalledWith(
      "book-1",
      expect.objectContaining({ totalCopies: 5 }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "book.updated", entityId: "book-1" })
    );
  });

  it("rejects a missing title and saves nothing", async () => {
    const repo: any = { create: jest.fn(), findById: jest.fn(), update: jest.fn() };
    const service = new BookService(repo);
    await expect(service.createBook({ title: "" }, TENANT)).rejects.toThrow(
      "Validation failed"
    );
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe("LeaveService.createLeaveRequest", () => {
  it("persists the request and logs leave.created", async () => {
    const leaveRepo: any = {
      create: jest.fn().mockResolvedValue("leave-1"),
      delete: jest.fn(),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new LeaveService(leaveRepo, {} as any, audit, {} as any);

    const id = await service.createLeaveRequest(
      {
        teacherId: "stf-1",
        teacherName: "TEST Teacher",
        status: "pending",
        reason: "TEST — Audit leave create",
      } as any,
      TENANT,
      USER
    );

    expect(id).toBe("leave-1");
    expect(leaveRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ teacherId: "stf-1", status: "pending" }),
      TENANT
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "leave.created", entityId: "leave-1" })
    );
  });
});

describe("StaffService.create (add staff)", () => {
  const valid = {
    personal: { fullName: "TEST Audit Teacher" },
    contact: { email: "test.audit.teacher@example.com", mobile: "03000000000" },
    professional: { personnelNo: "STF-TEST-1", designation: "Teacher" },
  };

  it("persists the staff member and logs staff.created", async () => {
    const repo: any = {
      findByEmail: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockResolvedValue({ id: "stf-1" }),
    };
    const service = new StaffService(repo, {} as any);
    const id = await service.create(valid as any, TENANT, USER);

    expect(id).toBe("stf-1");
    expect(repo.findByEmail).toHaveBeenCalledWith(TENANT, valid.contact.email);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT }),
      TENANT
    );
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "staff.created", entityId: "stf-1" })
    );
  });

  it("rejects a duplicate email and saves nothing", async () => {
    const repo: any = {
      findByEmail: jest.fn().mockResolvedValue({ id: "stf-existing" }),
      save: jest.fn(),
    };
    const service = new StaffService(repo, {} as any);
    await expect(service.create(valid as any, TENANT, USER)).rejects.toThrow(
      "already exists"
    );
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe("StudentService.addComment (report comments save)", () => {
  it("appends the comment and writes the array back whole", async () => {
    const existing = {
      id: "c-keep",
      comment: "Good progress this term.",
      commentedBy: "teacher-1",
      commentedAt: "2026-12-03T10:00:00.000Z",
      type: "comment",
    };
    const repo: any = {
      findById: jest.fn().mockResolvedValue({
        id: "student-1",
        fullName: "Ahmed Shah",
        classGrade: "Class 1",
        section: "A",
        rollNumber: 1,
        gender: "Male",
        status: "Active",
        comments: [existing],
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const service = new StudentService(repo as any);

    await service.addComment(TENANT, "student-1", "TEST — Audit report comment", USER);

    expect(repo.update).toHaveBeenCalledTimes(1);
    const [studentId, patch, tenantId] = repo.update.mock.calls[0];
    expect(studentId).toBe("student-1");
    expect(tenantId).toBe(TENANT);
    expect(patch.comments).toHaveLength(2);
    expect(patch.comments[0]).toEqual(existing);
    expect(patch.comments[1]).toEqual(
      expect.objectContaining({
        comment: "TEST — Audit report comment",
        commentedBy: USER,
        type: "comment",
      })
    );
    expect(patch.comments[1].id).toBeTruthy();
  });
});
