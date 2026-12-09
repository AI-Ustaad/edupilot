// Transcript / certificate / admit-card / ID-card service tests (Top 10 #5).
// All repositories are mocked: no Firestore, no writes anywhere.
import { TranscriptService, buildTranscriptPdfDoc } from "@/services/transcript.service";
import { CertificateService } from "@/services/certificate.service";
import { AdmitCardService } from "@/services/admit-card.service";
import { IdCardService } from "@/services/id-card.service";
import { buildTranscript } from "@/lib/utils/transcript";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});
jest.mock("@/services/AuditService", () => ({
  AuditService: jest.fn(() => ({ log: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock("@/lib/events", () => ({ eventBus: { publish: jest.fn() } }));

const TENANT = "tenant-test";

const STUDENT_DOC = {
  id: "stu-1",
  fullName: "Ahmed Shah",
  fatherName: "Shah",
  classGrade: "Class 10",
  section: "A",
  rollNumber: 5,
};

const MARKS = [
  { studentId: "stu-1", subject: "English", term: "1st Term", marksObtained: 88, totalMarks: 100, percentage: 88, grade: "A" },
  { studentId: "stu-1", subject: "Mathematics", term: "1st Term", marksObtained: 92, totalMarks: 100, percentage: 92, grade: "A+" },
];

function pdfText(buffer: Buffer): string {
  return buffer.toString("latin1");
}

describe("TranscriptService (READ-ONLY)", () => {
  let mockMarksService: any;
  let mockStudentRepo: any;
  let service: TranscriptService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMarksService = {
      findByStudent: jest.fn().mockResolvedValue(MARKS),
      // The self-healing paths must NEVER be called by the transcript service.
      listMarks: jest.fn(),
      getAggregatedResults: jest.fn(),
    };
    mockStudentRepo = { findById: jest.fn().mockResolvedValue(STUDENT_DOC) };
    service = new TranscriptService(mockMarksService, mockStudentRepo);
  });

  it("builds a transcript with GPA from a plain read only", async () => {
    const t = await service.getTranscript(TENANT, "stu-1");
    expect(mockMarksService.findByStudent).toHaveBeenCalledWith(TENANT, "stu-1");
    expect(mockMarksService.listMarks).not.toHaveBeenCalled();
    expect(mockMarksService.getAggregatedResults).not.toHaveBeenCalled();
    expect(t.student.fullName).toBe("Ahmed Shah");
    expect(t.cumulativeGpa).toBe(4.0);
    expect(t.terms).toHaveLength(1);
  });

  it("filters to one term when requested", async () => {
    const t = await service.getTranscript(TENANT, "stu-1", "Final Exams");
    expect(t.terms).toHaveLength(0);
    expect(t.cumulativeGpa).toBeNull();
  });

  it("throws when the student does not exist", async () => {
    mockStudentRepo.findById.mockResolvedValue(null);
    await expect(service.getTranscript(TENANT, "missing")).rejects.toThrow("Student not found");
  });

  it("produces a non-empty transcript PDF mentioning GPA", async () => {
    const buf = await service.getTranscriptPdf(TENANT, "stu-1");
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(500);
    const text = pdfText(buf);
    expect(text).toContain("Ahmed Shah");
    expect(text).toContain("GPA");
  });

  it("buildTranscriptPdfDoc renders an empty-marks transcript without crashing", () => {
    const t = buildTranscript(
      { studentId: "stu-1", fullName: "No Marks", classGrade: "Class 1", section: "A", rollNumber: 1 },
      []
    );
    const doc = buildTranscriptPdfDoc(t);
    const buf = Buffer.from(doc.output("arraybuffer"));
    expect(buf.length).toBeGreaterThan(500);
    expect(pdfText(buf)).toContain("No marks recorded");
  });
});

describe("CertificateService — 'Class Class 10' defect", () => {
  it("never renders 'Class Class 10' when classGrade already contains 'Class 10'", async () => {
    const mockRepo: any = { findById: jest.fn().mockResolvedValue(STUDENT_DOC) };
    const service = new CertificateService(mockRepo);
    const buf = await service.generateCertificate(TENANT, "stu-1", "degree");
    expect(buf.length).toBeGreaterThan(500);
    const text = pdfText(buf);
    expect(text).not.toContain("Class Class 10");
    expect(text).toContain("Class 10");
  });

  it("throws when the student does not exist", async () => {
    const mockRepo: any = { findById: jest.fn().mockResolvedValue(null) };
    const service = new CertificateService(mockRepo);
    await expect(service.generateCertificate(TENANT, "missing")).rejects.toThrow("Student not found");
  });
});

describe("AdmitCardService — single-student card", () => {
  it("generates a one-student admit card without touching the bulk route", async () => {
    const mockRepo: any = {
      findById: jest.fn().mockResolvedValue(STUDENT_DOC),
      findBySection: jest.fn(),
    };
    const service = new AdmitCardService(mockRepo);
    const buf = await service.generateAdmitCard(TENANT, "stu-1", "Final Exams", "Government High School Sahiwal");
    expect(buf.length).toBeGreaterThan(500);
    const text = pdfText(buf);
    expect(text).toContain("Ahmed Shah");
    expect(text).toContain("Final Exams");
    expect(mockRepo.findBySection).not.toHaveBeenCalled();
  });

  it("throws when the student does not exist", async () => {
    const mockRepo: any = { findById: jest.fn().mockResolvedValue(null), findBySection: jest.fn() };
    const service = new AdmitCardService(mockRepo);
    await expect(service.generateAdmitCard(TENANT, "missing", "Final Exams")).rejects.toThrow("Student not found");
  });
});

describe("IdCardService — CR80 cards", () => {
  it("generates a single CR80 ID card (85.6 x 54 mm) with front + back", async () => {
    const mockRepo: any = { findById: jest.fn().mockResolvedValue(STUDENT_DOC) };
    const service = new IdCardService(mockRepo);
    const buf = await service.generateIdCard(TENANT, "stu-1");
    expect(buf.length).toBeGreaterThan(500);
    const text = pdfText(buf);
    expect(text).toContain("Ahmed Shah");
    expect(text).toContain("STUDENT ID CARD");
  });

  it("generates bulk cards for a whole section", async () => {
    const mockRepo: any = { findBySection: jest.fn().mockResolvedValue([STUDENT_DOC, { ...STUDENT_DOC, id: "stu-2", fullName: "Ayaan Shah" }]) };
    const service = new IdCardService(mockRepo);
    const buf = await service.generateBulkIdCards(TENANT, "Class 10", "A");
    expect(buf.length).toBeGreaterThan(500);
    expect(pdfText(buf)).toContain("Ayaan Shah");
  });

  it("throws when a section has no students", async () => {
    const mockRepo: any = { findBySection: jest.fn().mockResolvedValue([]) };
    const service = new IdCardService(mockRepo);
    await expect(service.generateBulkIdCards(TENANT, "Class 10", "Z")).rejects.toThrow("No students found");
  });
});
