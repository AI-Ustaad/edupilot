/**
 * services/id-card.service.ts
 *
 * Student ID cards (Top 10 #5) as CR80 cards — 85.6 × 54 mm, the ISO/IEC
 * 7810 ID-1 credit-card size — rendered with jsPDF, one card front + one
 * card back per page pair. Read-only: only reads students, never writes.
 */
import { StudentRepository } from "@/repositories/student.repository";
import type { IStudentRepository } from "@/interfaces/IStudentRepository";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import jsPDF from "jspdf";
import type { StudentDocument } from "@/documents/StudentDocument";

/** A student row as rendered on an ID card (legacy rows may use `className` / `sectionName`). */
type IdCardStudent = StudentDocument & { id?: string; className?: string; sectionName?: string };

const CARD_W = 85.6;
const CARD_H = 54;

export class IdCardService {
  private studentRepo: IStudentRepository;

  constructor(studentRepo?: IStudentRepository) {
    this.studentRepo = studentRepo ?? new StudentRepository();
  }

  async generateIdCard(tenantId: string, studentId: string, schoolName?: string, academicYear?: string): Promise<Buffer> {
    const studentData = await this.studentRepo.findById(studentId, tenantId);
    if (!studentData) {
      throw new Error("Student not found");
    }
    // T6: when the caller supplies no school name, resolve it from the
    // tenant's stored data (neutral "Your School" when unconfigured).
    const resolvedName = schoolName ?? (await resolveSchoolDisplay(tenantId)).name;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [CARD_W, CARD_H] });
    renderIdCardFront(doc, studentData, resolvedName, academicYear);
    doc.addPage([CARD_W, CARD_H], "landscape");
    renderIdCardBack(doc, studentData, resolvedName);
    return Buffer.from(doc.output("arraybuffer"));
  }

  async generateBulkIdCards(
    tenantId: string,
    classGrade: string,
    section: string,
    schoolName?: string,
    academicYear?: string
  ): Promise<Buffer> {
    const students = await this.studentRepo.findBySection(classGrade, section, tenantId);
    if (students.length === 0) {
      throw new Error("No students found");
    }
    const resolvedName = schoolName ?? (await resolveSchoolDisplay(tenantId)).name;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [CARD_W, CARD_H] });
    students.forEach((student: IdCardStudent, i: number) => {
      if (i > 0) doc.addPage([CARD_W, CARD_H], "landscape");
      renderIdCardFront(doc, student, resolvedName, academicYear);
      doc.addPage([CARD_W, CARD_H], "landscape");
      renderIdCardBack(doc, student, resolvedName);
    });
    return Buffer.from(doc.output("arraybuffer"));
  }
}

function renderIdCardFront(doc: jsPDF, student: IdCardStudent, schoolName?: string, academicYear?: string): void {
  const school = schoolName || "Your School";
  doc.setFillColor(30, 58, 138);
  doc.rect(0, 0, CARD_W, 14, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(school, CARD_W / 2, 6, { align: "center" });
  doc.setFontSize(7);
  doc.text("STUDENT ID CARD", CARD_W / 2, 11, { align: "center" });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text(student?.fullName || "N/A", 5, 22);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(`Father: ${student?.fatherName || student?.guardianName || "N/A"}`, 5, 28);
  doc.text(
    `${formatClassLabel(student?.classGrade || student?.className || "")} - Section ${cleanSectionName(student?.section || student?.sectionName || "A")}  |  Roll: ${student?.rollNumber ?? "N/A"}`,
    5,
    34
  );
  doc.text(`Student ID: ${student?.id || "N/A"}`, 5, 40);
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  // T2: the session year is received via parameter — never a literal. With
  // none supplied the line omits the session rather than inventing one.
  doc.text(`Issued: ${new Date().toLocaleDateString("en-GB")}${academicYear ? `  •  Session ${academicYear}` : ""}`, 5, 49);
}

function renderIdCardBack(doc: jsPDF, student: IdCardStudent, schoolName?: string): void {
  const school = schoolName || "Your School";
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("STUDENT ID CARD — TERMS", CARD_W / 2, 8, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text("1. This card is the property of the school and must be", 5, 16);
  doc.text("    carried on campus at all times.", 5, 20);
  doc.text("2. If found, please return it to the school office:", 5, 26);
  doc.text(`    ${school}.`, 5, 30);
  doc.text(`3. Card holder: ${student?.fullName || "N/A"} (Roll ${student?.rollNumber ?? "N/A"}).`, 5, 36);
  doc.text("4. Misuse of this card is a disciplinary offence.", 5, 42);
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text("This card does not replace any government-issued identity document.", 5, 49);
}
