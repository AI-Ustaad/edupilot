// services/marks.service.ts
import { MarksRepository } from "@/repositories/marks.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { SaveMarkSchema, BulkPublishSchema, SkillsSchema } from "@/validators/marks";
import { invalidateCache } from "@/lib/cache";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { ParentAlertService, resultsEmailBody } from "@/services/parent-alert.service";
import { logger } from "@/lib/logger/logger";
import type { IMarksRepository } from "@/interfaces/IMarksRepository";
import type { Mark } from "@/types/marks";
import type { StudentDocument } from "@/documents/StudentDocument";

/** A stored mark may carry legacy `examType` / `rollNumber` fields. */
type MarkWithLegacyFields = Mark & { id: string; examType?: string; rollNumber?: string | number };
/** A stored student may carry legacy `firstName` / `name` fields. */
type StudentWithLegacyNames = StudentDocument & { id?: string; firstName?: string; name?: string };
import type { IMarksService } from "@/interfaces/IMarksService";
import { NotFoundException, BusinessError } from "@/errors/AppError";
import { formatClassLabel, cleanSectionName, normalizeSectionName, canonicalizeSubject, normalizeTerm } from "@/lib/utils/formatClassLabel";
import { calculateGrade } from "@/lib/utils/grading";
import { AcademicYearService } from "@/services/academic-year.service";
import { deriveAcademicYearName, normalizeAcademicYearName } from "@/lib/utils/academic-year";

export class MarksService implements IMarksService {
  private audit: AuditService;
  private validation: ValidationService;
  private studentRepo: StudentRepository;
  private parentsRepo: ParentsRepository;
  private alertService: ParentAlertService;
  private academicYearService: AcademicYearService;

  constructor(
    private repo: IMarksRepository = new MarksRepository(),
    studentRepo?: StudentRepository,
    parentsRepo?: ParentsRepository,
    alertService?: ParentAlertService,
    academicYearService?: AcademicYearService
  ) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.parentsRepo = parentsRepo ?? new ParentsRepository();
    // Share this service's repos with the alert service so recipient
    // resolution reads the same student/parent records (and the same
    // mocks in tests).
    this.alertService = alertService ?? new ParentAlertService(undefined, this.parentsRepo, this.studentRepo);
    this.academicYearService = academicYearService ?? new AcademicYearService();
  }

  /**
   * T2: the tenant's current academic year — the stored isCurrent record,
   * else derived from today's date. A lookup failure must never block saving
   * a mark, so it falls back to the pure derivation (no write, no literal).
   */
  private async resolveCurrentAcademicYearName(tenantId: string): Promise<string> {
    try {
      const current = await this.academicYearService.getCurrentAcademicYear(tenantId);
      return current.name;
    } catch {
      return deriveAcademicYearName(new Date());
    }
  }

  async saveMark(data: unknown, tenantId: string, userId: string): Promise<{ id: string; message: string }> {
    const parsed = this.validation.validateOrThrow(SaveMarkSchema, data);

    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) {
      throw new NotFoundException("Student not found");
    }
    const studentClass = (student as any).classGrade || (student as any).className;
    if (!studentClass) {
      throw new BusinessError("Student has no class assignment");
    }

    const subject = canonicalizeSubject(parsed.subject);
    const marksObtained = parsed.marksObtained ?? parsed.obtainedMarks ?? 0;
    const rawTerm = parsed.term || parsed.examType || "Final Exams";
    const term = normalizeTerm(rawTerm);
    // T2: an explicit academicYear is normalised and kept (legacy marks saved
    // under an older year stay under that year); otherwise the tenant's current
    // year from AcademicYearService (record, else derived) — never a literal.
    const academicYear =
      normalizeAcademicYearName(typeof parsed.academicYear === "string" ? parsed.academicYear : "") ??
      (await this.resolveCurrentAcademicYearName(tenantId));
    const rollNumber = parsed.rollNumber ?? student.rollNumber ?? "";
    const markDocId = `${parsed.studentId}_${term.replace(/\s+/g, "")}_${subject.replace(/\s+/g, "")}`;

    await this.repo.upsert(markDocId, {
      studentId: parsed.studentId,
      studentName: parsed.studentName || student.fullName,
      rollNumber,
      // Audit 30 Dec 2026: store normalised class/section (with
      // sectionName/className fallbacks and the payload's section as
      // last resort) — raw values / silent "A" default misfiled marks
      // so /result showed "No marks" for custom sections.
      classGrade: formatClassLabel(studentClass),
      section:
        normalizeSectionName(student.section || (student as any).sectionName) ||
        normalizeSectionName((parsed as any).section) ||
        "A",
      term,
      examType: term,
      academicYear,
      subject,
      marksObtained,
      totalMarks: parsed.totalMarks,
      percentage: parsed.percentage,
      grade: parsed.grade,
      skills: parsed.skills,
      deleted: false,
      createdBy: userId,
      updatedBy: userId,
    }, tenantId);
    await invalidateCache(`dashboard:${tenantId}`);
    await invalidateCache(`results:${tenantId}`);
    await invalidateCache(`marks:${tenantId}`);

    await this.audit.log({ action: "mark.saved", userId, tenantId, entityId: markDocId, entityType: "mark", metadata: { studentId: parsed.studentId, subject, term } });
    await eventBus.publish(EVENTS.MARKS_ENTERED, { tenantId, markId: markDocId, studentId: parsed.studentId, subject, term, marksObtained, totalMarks: parsed.totalMarks }, tenantId);

    return { id: markDocId, message: "Mark saved successfully" };
  }

  async listMarks(tenantId: string, filters?: { classGrade?: string; section?: string; term?: string; subject?: string; studentId?: string; academicYear?: string }): Promise<(Mark & { id: string })[]> {
    const normGrade = filters?.classGrade ? formatClassLabel(filters.classGrade) : undefined;
    const normSec = filters?.section ? cleanSectionName(filters.section) : undefined;
    const requestedTerm = filters?.term ? normalizeTerm(filters.term) : undefined;
    // T2: reads never filter by academic year unless the caller passes it
    // explicitly — legacy marks saved under another year must not be lost.
    const requestedYear = filters?.academicYear ? normalizeAcademicYearName(filters.academicYear) ?? filters.academicYear : undefined;
    const normFilters = filters ? {
      ...filters,
      ...(normGrade ? { classGrade: normGrade } : {}),
      ...(normSec ? { section: normSec } : {}),
      ...(requestedTerm ? { term: requestedTerm } : {}),
      ...(requestedYear ? { academicYear: requestedYear } : {}),
    } : undefined;

    // Pure read: return exactly what is stored, filtered only by the
    // caller's filters (normalised above). Reads never write, never invent
    // marks, and never hide stored marks. Legacy "Science" subjects are
    // displayed via the repository's canonicalization only; the stored
    // document is never rewritten here (see
    // scripts/migrations/cleanup-fabricated-marks.ts --rekey-science).
    const marks: MarkWithLegacyFields[] = await this.repo.findWithFilters(tenantId, normFilters);

    // Plain term filter only: a stored mark whose term matches the
    // requested term is returned, whatever the subject or term is.
    if (requestedTerm) {
      return marks.filter(m => normalizeTerm(m.term || m.examType) === requestedTerm);
    }

    return marks;
  }

  async findByStudent(tenantId: string, studentId: string): Promise<(Mark & { id: string })[]> {
    return this.repo.findByStudent(tenantId, studentId);
  }

  async deleteMark(id: string, tenantId: string, userId: string): Promise<void> {
    const mark = await this.repo.findById(id, tenantId);
    await this.repo.softDeleteMark(id, tenantId, userId);
    await invalidateCache(`dashboard:${tenantId}`);
    await invalidateCache(`results:${tenantId}`);
    await this.audit.log({ action: "mark.deleted", userId, tenantId, entityId: id, entityType: "mark", metadata: { studentId: mark?.studentId, subject: mark?.subject, term: mark?.term } });
    await eventBus.publish(EVENTS.MARKS_DELETED, { tenantId, markId: id, studentId: mark?.studentId, subject: mark?.subject, term: mark?.term, deletedBy: userId }, tenantId);
  }

  async saveSkills(data: unknown, tenantId: string, userId: string): Promise<{ success: true; studentId: string; term: string; subject: string; skills: Record<string, number> }> {
    const parsed = this.validation.validateOrThrow(SkillsSchema, data);

    const student = await this.studentRepo.findById(parsed.studentId, tenantId);
    if (!student) {
      throw new NotFoundException("Student not found");
    }
    const studentClass = (student as any).classGrade || (student as any).className;
    if (!studentClass) {
      throw new BusinessError("Student has no class assignment");
    }

    const existingMarks = await this.repo.findWithFilters(tenantId, { studentId: parsed.studentId, term: parsed.term, subject: parsed.subject });
    // Audit 31: attach skills to the REAL mark doc when one exists
    // (not a 0/0 placeholder twin), and merge into its existing
    // skills map — wholesale replace dropped previously recorded
    // skills from history on every new save.
    const target = existingMarks.find((m: any) => Number(m.totalMarks) > 0) || existingMarks[0];
    const mergedSkills = { ...((target as any)?.skills || {}), ...(parsed.skills || {}) };

    if (existingMarks.length === 0) {
      await this.repo.create({
        studentId: parsed.studentId,
        term: parsed.term,
        subject: parsed.subject,
        skills: mergedSkills,
        classGrade: formatClassLabel(studentClass),
        section: normalizeSectionName(student.section || (student as any).sectionName) || "A",
        marksObtained: 0,
        totalMarks: 0,
        percentage: 0,
        grade: "",
        tenantId,
        createdBy: userId,
        updatedBy: userId,
        deleted: false
      }, tenantId);
    } else {
      await this.repo.replaceSkills(target.id, mergedSkills, userId);
    }
    await this.audit.log({ action: "skill.recorded", userId, tenantId, entityId: parsed.studentId, entityType: "skill", metadata: { studentId: parsed.studentId, subject: parsed.subject, term: parsed.term, skills: parsed.skills } });
    // Audit 31: return the saved skills so the client can show them
    // in Skills History immediately, without depending on a refetch.
    return { success: true, studentId: parsed.studentId, term: parsed.term, subject: parsed.subject, skills: mergedSkills };
  }

  /** Audit 27 Dec 2026: skills had no delete. Remove the named skill
   * key from every marks doc of the student (tenant-scoped). */
  async deleteSkill(tenantId: string, studentId: string, skill: string, userId: string): Promise<number> {
    const docs = await this.repo.findWithFilters(tenantId, { studentId });
    let changed = 0;
    for (const doc of docs as any[]) {
      if (doc.skills && Object.prototype.hasOwnProperty.call(doc.skills, skill)) {
        const next = { ...doc.skills };
        delete next[skill];
        await this.repo.replaceSkills(doc.id, next, userId);
        changed += 1;
      }
    }
    await this.audit.log({ action: "skill.deleted", userId, tenantId, entityId: studentId, entityType: "skill", metadata: { studentId, skill, changed } });
    return changed;
  }

  async getSkills(tenantId: string, studentId: string, term?: string): Promise<Record<string, number>[]> {
    return this.repo.findSkills(tenantId, studentId, term);
  }

  async getAggregatedResults(tenantId: string, classGrade: string, section: string, term: string): Promise<{ studentId: string; studentName: string; rollNumber: string | number; marks: (Mark & { id: string })[]; totalObtained: number; totalMax: number; percentage: string; grade: string }[]> {
    const normGrade = formatClassLabel(classGrade);
    const normSec = cleanSectionName(section);
    const normTerm = normalizeTerm(term);
    // Pure read: return exactly what is stored. Never seed marks, never
    // rewrite legacy "Science" documents on read (see
    // scripts/migrations/cleanup-fabricated-marks.ts --rekey-science).
    const marks = await this.repo.findWithFilters(tenantId, { classGrade: normGrade, section: normSec, term: normTerm });

    const marksByStudent = new Map<string, (Mark & { id: string })[]>();
    for (const mark of marks) { const list = marksByStudent.get(mark.studentId) || []; list.push(mark); marksByStudent.set(mark.studentId, list); }

    const studentIds = Array.from(marksByStudent.keys());
    const studentDocs = studentIds.length > 0 ? await this.studentRepo.batchFindByIds(tenantId, studentIds) : [];
    const studentMap = new Map<string, any>(studentDocs.map((s: any) => [s.id || "", s]));

    const results: { studentId: string; studentName: string; rollNumber: string | number; marks: (Mark & { id: string })[]; totalObtained: number; totalMax: number; percentage: string; grade: string }[] = [];
    for (const [studentId, studentMarks] of marksByStudent) {
      const student = studentMap.get(studentId);
      const studentName = student?.fullName || student?.firstName || studentMarks[0]?.studentName || "Unknown";
      const rollNumber = student?.rollNumber ?? (studentMarks[0] as MarkWithLegacyFields)?.rollNumber ?? "-";
      
      // Standardize per-subject grade using canonical calculateGrade
      const normalizedMarks = studentMarks.map(m => {
        const markPct = m.percentage ?? (Number(m.totalMarks) > 0 ? (Number(m.marksObtained) / Number(m.totalMarks)) * 100 : 0);
        return {
          ...m,
          grade: calculateGrade(markPct),
          percentage: Number(markPct),
        };
      });

      const totalObtained = normalizedMarks.reduce((sum, m) => sum + (Number(m.marksObtained) || 0), 0);
      const totalMax = normalizedMarks.reduce((sum, m) => sum + (Number(m.totalMarks) || 0), 0);
      const pct = totalMax > 0 ? ((totalObtained / totalMax) * 100) : 0;
      const percentage = pct.toFixed(2);
      const grade = calculateGrade(pct);
      results.push({ studentId, studentName, rollNumber, marks: normalizedMarks, totalObtained, totalMax, percentage, grade });
    }
    results.sort((a, b) => parseFloat(b.percentage) - parseFloat(a.percentage));
    return results;
  }

  async publishResults(data: unknown, tenantId: string, userId: string): Promise<{ students: number; emailsSent: number }> {
    const parsed = this.validation.validateOrThrow(BulkPublishSchema, data);
    const marks: MarkWithLegacyFields[] = await this.repo.findWithFilters(tenantId, { classGrade: parsed.classGrade, section: parsed.section, term: parsed.term });
    const studentIds = [...new Set(marks.map(m => m.studentId))];
    if (studentIds.length === 0) return { students: 0, emailsSent: 0 };

    const allStudents: StudentWithLegacyNames[] = await this.studentRepo.batchFindByIds(tenantId, studentIds);

    // Results alerts go through ParentAlertService: portal parent doc first
    // (primaryParentId / parentId), then the student record's guardian /
    // parent email. Every attempt is written to the alert-deliveries log
    // (sent / failed / no-email) and a re-publish never re-mails a parent —
    // dedupe is per student + term + class. Parents with a portal account
    // also get the alert in-app.
    let emailsSent = 0;
    await Promise.allSettled(
      allStudents.map(async (s) => {
        const studentName = s.fullName || s.firstName || s.name || "Your child";
        const recipient = await this.alertService.resolveRecipient(s, tenantId);
        const { subject, html } = resultsEmailBody(studentName, parsed.term);
        const outcome = await this.alertService.sendAlert({
          tenantId,
          studentId: s.id,
          studentName,
          type: "results",
          subject,
          html,
          dedupeKey: `${tenantId}:results:${s.id}:${parsed.term}:${parsed.classGrade}-${parsed.section}`,
          recipient,
        });
        if (outcome.sent) emailsSent++;
      })
    );

    await invalidateCache(`results:${tenantId}`);
    await invalidateCache(`dashboard:${tenantId}`);

    await eventBus.publish(EVENTS.RESULT_PUBLISHED, { tenantId, classGrade: parsed.classGrade, section: parsed.section, term: parsed.term, studentCount: studentIds.length, publishedBy: userId }, tenantId);
    await this.audit.log({ action: "result.published", userId, tenantId, entityType: "result", metadata: { classGrade: parsed.classGrade, section: parsed.section, term: parsed.term, studentCount: studentIds.length } });

    return { students: studentIds.length, emailsSent };
  }
}
