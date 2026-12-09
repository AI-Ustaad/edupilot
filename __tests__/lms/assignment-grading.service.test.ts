// __tests__/lms/assignment-grading.service.test.ts
// Assignment grading + marks rollup (Top 10 #6), with mocked repos.
import { AssignmentService } from "@/services/assignment.service";
import { EVENTS } from "@/lib/events/event-types";

// NOTE: `var` (not `const`) for mockStudentRepo — services/marks.service.ts
// pulls in parent-alert.service, which constructs a StudentRepository at
// MODULE scope, i.e. while this file's imports load and before any `const`
// above would be initialised (TDZ). `var` is hoisted, so the factory's
// closure sees `undefined` at import time and the real object afterwards.
var mockStudentRepo: any = {
  findById: jest.fn(),
};
const mockStorageRepo = {
  uploadFile: jest.fn(),
};
const mockAuditLog = jest.fn();

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/repositories/student.repository", () => ({
  StudentRepository: jest.fn(() => mockStudentRepo),
}));
jest.mock("@/repositories/storage.repository", () => ({
  StorageRepository: jest.fn(() => mockStorageRepo),
}));
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
jest.mock("@/lib/cache", () => ({ invalidateCache: jest.fn() }));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const mockPublish = (require("@/lib/events") as any).eventBus.publish as jest.Mock;
const mockInvalidateCache = (require("@/lib/cache") as any).invalidateCache as jest.Mock;

describe("AssignmentService grading (LMS #6)", () => {
  const tenantId = "test-tenant";
  const userId = "teacher-1";
  const studentId = "student-1";

  let repo: any;
  let marksService: any;
  let service: AssignmentService;

  const assignmentA1 = {
    id: "a1", title: "Algebra HW", classGrade: "Class 1", section: "A",
    subject: "Mathematics", totalMarks: 100, dueDate: "2027-12-10",
  };
  const assignmentA2 = {
    id: "a2", title: "Geometry HW", classGrade: "Class 1", section: "A",
    subject: "Mathematics", totalMarks: 100, dueDate: "2027-12-12",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockStudentRepo.findById.mockResolvedValue({
      id: studentId, fullName: "Ahmed Shah", classGrade: "Class 1", section: "A",
    });
    mockAuditLog.mockResolvedValue(undefined);
    mockPublish.mockResolvedValue(undefined);
    mockInvalidateCache.mockResolvedValue(undefined);

    repo = {
      findById: jest.fn(),
      findAll: jest.fn(),
      findSubmissionsByAssignment: jest.fn(),
      findSubmissionsByStudent: jest.fn(),
      findSubmissionById: jest.fn(),
      updateSubmission: jest.fn().mockResolvedValue(undefined),
      createSubmission: jest.fn().mockResolvedValue("sub-new"),
    };
    marksService = { saveMark: jest.fn().mockResolvedValue({ id: "m1", message: "ok" }) };
    service = new AssignmentService(repo, marksService);
  });

  describe("gradeSubmission", () => {
    beforeEach(() => {
      repo.findSubmissionById.mockResolvedValue({
        id: "sub-1", assignmentId: "a2", studentId, status: "submitted",
      });
      repo.findById.mockResolvedValue(assignmentA2);
      repo.findAll.mockResolvedValue([assignmentA1, assignmentA2]);
      // Post-grade reads: a1 already graded 80/100, a2 now graded 60/100.
      repo.findSubmissionsByAssignment.mockImplementation(async (id: string) => {
        if (id === "a1") return [{ id: "sub-0", studentId, status: "graded", marksObtained: 80 }];
        if (id === "a2") return [{ id: "sub-1", studentId, status: "graded", marksObtained: 60 }];
        return [];
      });
    });

    test("grades a submitted assignment and rolls the subject average into marks", async () => {
      const result = await service.gradeSubmission(
        { submissionId: "sub-1", marksObtained: 60, feedback: "Good effort" },
        tenantId,
        userId
      );

      expect(result).toEqual({ id: "sub-1", marksObtained: 60, totalMarks: 100, percentage: 60 });
      expect(repo.updateSubmission).toHaveBeenCalledWith("sub-1", expect.objectContaining({
        status: "graded",
        marksObtained: 60,
        feedback: "Good effort",
        gradedBy: userId,
      }), tenantId);
      expect(mockPublish).toHaveBeenCalledWith(
        EVENTS.ASSIGNMENT_GRADED,
        expect.objectContaining({ studentId, marksObtained: 60, totalMarks: 100 }),
        tenantId
      );
      // Mean of 80 and 60 → 70/100 under term "Assignments".
      expect(marksService.saveMark).toHaveBeenCalledWith(expect.objectContaining({
        studentId,
        term: "Assignments",
        subject: "Mathematics",
        marksObtained: 70,
        totalMarks: 100,
        percentage: 70,
        grade: "B",
      }), tenantId, userId);
    });

    test("re-grading is allowed (graded → graded)", async () => {
      repo.findSubmissionById.mockResolvedValue({
        id: "sub-1", assignmentId: "a2", studentId, status: "graded", marksObtained: 60,
      });
      const result = await service.gradeSubmission(
        { submissionId: "sub-1", marksObtained: 75 },
        tenantId,
        userId
      );
      expect(result.marksObtained).toBe(75);
      expect(repo.updateSubmission).toHaveBeenCalled();
    });

    test("rejects marks above totalMarks", async () => {
      await expect(
        service.gradeSubmission({ submissionId: "sub-1", marksObtained: 101 }, tenantId, userId)
      ).rejects.toThrow("exceed total marks");
      expect(repo.updateSubmission).not.toHaveBeenCalled();
      expect(marksService.saveMark).not.toHaveBeenCalled();
    });

    test("rejects grading an unsubmitted (assigned) submission", async () => {
      repo.findSubmissionById.mockResolvedValue({
        id: "sub-1", assignmentId: "a2", studentId, status: "assigned",
      });
      await expect(
        service.gradeSubmission({ submissionId: "sub-1", marksObtained: 50 }, tenantId, userId)
      ).rejects.toThrow("not been submitted");
      expect(repo.updateSubmission).not.toHaveBeenCalled();
    });
  });

  describe("submitAssignmentContent — resubmission guard", () => {
    beforeEach(() => {
      repo.findById.mockResolvedValue(assignmentA1);
    });

    test("first submit creates a submission with status submitted", async () => {
      repo.findSubmissionsByStudent.mockResolvedValue([]);
      const result = await service.submitAssignmentContent(
        { assignmentId: "a1", studentId, textContent: "My answer" },
        tenantId,
        userId
      );
      expect(result).toEqual({ id: "sub-new", status: "submitted", late: false });
      expect(repo.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({ status: "submitted", textContent: "My answer" }),
        tenantId
      );
    });

    test("a second submit while submitted is rejected", async () => {
      repo.findSubmissionsByStudent.mockResolvedValue([
        { id: "sub-1", assignmentId: "a1", studentId, status: "submitted" },
      ]);
      await expect(
        service.submitAssignmentContent({ assignmentId: "a1", studentId, textContent: "Again" }, tenantId, userId)
      ).rejects.toThrow("already been submitted");
      expect(repo.createSubmission).not.toHaveBeenCalled();
      expect(repo.updateSubmission).not.toHaveBeenCalled();
    });

    test("after teacher reopen (status assigned) the student can resubmit in place", async () => {
      repo.findSubmissionsByStudent.mockResolvedValue([
        { id: "sub-1", assignmentId: "a1", studentId, status: "assigned", textContent: "Old" },
      ]);
      const result = await service.submitAssignmentContent(
        { assignmentId: "a1", studentId, textContent: "Revised answer" },
        tenantId,
        userId
      );
      expect(result.id).toBe("sub-1");
      expect(repo.updateSubmission).toHaveBeenCalledWith("sub-1", expect.objectContaining({
        status: "submitted",
        textContent: "Revised answer",
      }), tenantId);
      expect(repo.createSubmission).not.toHaveBeenCalled();
    });

    test("submitting after the due date flags late", async () => {
      repo.findSubmissionsByStudent.mockResolvedValue([]);
      repo.findById.mockResolvedValue({ ...assignmentA1, dueDate: "2026-01-01" });
      const result = await service.submitAssignmentContent(
        { assignmentId: "a1", studentId, textContent: "Late work" },
        tenantId,
        userId
      );
      expect(result.late).toBe(true);
      expect(repo.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({ late: true }),
        tenantId
      );
    });
  });

  describe("reopenSubmission", () => {
    test("graded → assigned, marks and feedback cleared", async () => {
      repo.findSubmissionById.mockResolvedValue({
        id: "sub-1", assignmentId: "a1", studentId, status: "graded", marksObtained: 80,
      });
      await service.reopenSubmission("sub-1", tenantId, userId);
      expect(repo.updateSubmission).toHaveBeenCalledWith("sub-1", expect.objectContaining({
        status: "assigned",
        marksObtained: null,
        feedback: "",
      }), tenantId);
    });

    test("only a graded submission can be reopened", async () => {
      repo.findSubmissionById.mockResolvedValue({
        id: "sub-1", assignmentId: "a1", studentId, status: "submitted",
      });
      await expect(service.reopenSubmission("sub-1", tenantId, userId)).rejects.toThrow(
        "Only a graded submission can be reopened"
      );
    });
  });

  describe("listAssignmentsForStudent", () => {
    test("returns only the student's class+section with per-assignment status", async () => {
      repo.findAll.mockResolvedValue([assignmentA1, assignmentA2,
        { id: "a3", title: "Other class", classGrade: "Class 2", section: "A", subject: "Mathematics" },
        { id: "a4", title: "Other section", classGrade: "Class 1", section: "B", subject: "Mathematics" },
      ]);
      repo.findSubmissionsByStudent.mockResolvedValue([
        { id: "sub-1", assignmentId: "a1", studentId, status: "graded", marksObtained: 80 },
      ]);
      const list = await service.listAssignmentsForStudent(studentId, tenantId);
      expect(list.map((a) => a.id)).toEqual(["a1", "a2"]);
      expect(list[0]).toMatchObject({ status: "graded", late: false });
      expect(list[0].submission).toMatchObject({ id: "sub-1" });
      expect(list[1]).toMatchObject({ status: "assigned", submission: null });
    });
  });
});
