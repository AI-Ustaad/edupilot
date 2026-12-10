/**
 * services/transcript.service.ts
 *
 * Transcripts, GPA & report data (Top 10 #5).
 *
 * READ-ONLY BY DESIGN: this service never writes to Firestore. It reads via
 * MarksService.findByStudent (a plain read) and StudentRepository.findById.
 * It deliberately does NOT call MarksService.listMarks / getAggregatedResults,
 * whose self-healing paths upsert canonical marks — a transcript must never
 * re-seed or change marks. If a student has no marks, the transcript simply
 * has empty terms.
 */
import jsPDF from "jspdf";
import { MarksService } from "@/services/marks.service";
import { StudentRepository } from "@/repositories/student.repository";
import { buildTranscript, type Transcript, type TranscriptStudentInfo } from "@/lib/utils/transcript";
import type { StudentDocument } from "@/documents/StudentDocument";

/** A stored student may carry legacy `name` / `className` / `sectionName` fields. */
type StudentWithLegacyNames = StudentDocument & { id?: string; name?: string; className?: string; sectionName?: string };
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import { NotFoundException } from "@/errors/AppError";

export class TranscriptService {
  private marksService: MarksService;
  private studentRepo: StudentRepository;

  constructor(marksService?: MarksService, studentRepo?: StudentRepository) {
    this.marksService = marksService ?? new MarksService();
    this.studentRepo = studentRepo ?? new StudentRepository();
  }

  async getTranscript(tenantId: string, studentId: string, term?: string): Promise<Transcript> {
    const studentData = await this.studentRepo.findById(studentId, tenantId);
    if (!studentData) {
      throw new NotFoundException("Student not found");
    }
    const s = studentData as StudentWithLegacyNames;
    const student: TranscriptStudentInfo = {
      studentId,
      fullName: s.fullName || s.name || "N/A",
      fatherName: s.fatherName || s.guardianName,
      classGrade: s.classGrade || s.className,
      section: s.section || s.sectionName,
      rollNumber: s.rollNumber,
    };

    // READ-ONLY: findByStudent is a plain Firestore read (no self-heal).
    const marks = await this.marksService.findByStudent(tenantId, studentId);
    return buildTranscript(student, marks, term ? [term] : undefined);
  }

  async getTranscriptPdf(
    tenantId: string,
    studentId: string,
    term?: string,
    schoolName?: string
  ): Promise<Buffer> {
    const transcript = await this.getTranscript(tenantId, studentId, term);
    // T6: when the caller supplies no school name, resolve it from the
    // tenant's stored data (neutral "Your School" when unconfigured).
    const resolvedName = schoolName ?? (await resolveSchoolDisplay(tenantId)).name;
    const doc = buildTranscriptPdfDoc(transcript, resolvedName);
    return Buffer.from(doc.output("arraybuffer"));
  }
}

/** Renders the transcript as an A4 jsPDF document (pure, unit-testable). */
export function buildTranscriptPdfDoc(transcript: Transcript, schoolName?: string): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const school = schoolName || "Your School";
  const s = transcript.student;
  const cls = formatClassLabel(s.classGrade || "");
  const sec = cleanSectionName(s.section || "A");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(school, 105, 20, { align: "center" });
  doc.setFontSize(13);
  doc.text("OFFICIAL ACADEMIC TRANSCRIPT", 105, 28, { align: "center" });
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text("GPA scale (international 4.0 standard): A+ 4.0, A 4.0, B 3.0, C 2.0, D 1.0, F 0.0", 105, 34, { align: "center" });
  doc.line(20, 38, 190, 38);

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(`Student: ${s.fullName}`, 20, 47);
  doc.text(`Father: ${s.fatherName || "N/A"}`, 20, 54);
  doc.text(`${cls} - Section ${sec}  |  Roll No: ${s.rollNumber ?? "N/A"}`, 20, 61);
  doc.text(`Result: ${transcript.passed ? "PASS" : "FAIL"}  |  Overall: ${transcript.overallPercentage}% (${transcript.overallGrade})`, 20, 68);
  doc.text(
    `Cumulative GPA: ${transcript.cumulativeGpa !== null ? transcript.cumulativeGpa.toFixed(2) : "—"} (4.0 scale)`,
    20,
    75
  );

  let y = 86;
  if (transcript.terms.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.text("No marks recorded for this student yet.", 20, y);
  }
  for (const block of transcript.terms) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(`${block.term}  —  ${block.totalObtained}/${block.totalMax}  (${block.percentage}%, ${block.grade})  GPA ${block.gpa !== null ? block.gpa.toFixed(2) : "—"}`, 20, y);
    y += 7;
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("Subject", 20, y);
    doc.text("Obtained", 95, y, { align: "center" });
    doc.text("Total", 125, y, { align: "center" });
    doc.text("Grade", 155, y, { align: "center" });
    doc.text("GP", 180, y, { align: "center" });
    y += 6;
    doc.setFont("helvetica", "normal");
    for (const row of block.subjects) {
      if (y > 270) {
        doc.addPage();
        y = 20;
      }
      doc.text(row.subject, 20, y);
      doc.text(String(row.marksObtained), 95, y, { align: "center" });
      doc.text(String(row.totalMarks), 125, y, { align: "center" });
      doc.text(row.grade, 155, y, { align: "center" });
      doc.text(row.gradePoint !== null ? row.gradePoint.toFixed(1) : "—", 180, y, { align: "center" });
      y += 6;
    }
    y += 5;
  }

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(`Issued: ${new Date(transcript.generatedAt).toLocaleDateString("en-GB")}`, 20, 282);
  doc.text("Principal's Signature", 150, 282);
  return doc;
}
