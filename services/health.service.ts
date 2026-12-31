// services/health.service.ts
// Student health / medical records (Top 10 feature #4).
//
// Ownership is enforced HERE, not in the routes: every read goes through
// canViewHealth (admin = all, teacher = own classes only, parent = own
// child only). A parent asking for another child's record gets a denied
// error, never the record; a teacher asking outside their classes gets the
// same. Routes re-check with canViewHealth before calling getHealth, so a
// scope bug in one layer cannot leak data through the other.
//
// Teacher class scope: the staff document (looked up by the teacher's auth
// email — StaffRepository.findByEmail, the same lookup StaffService uses
// for duplicate-email checks) carries `academic.classesAssigned`, entries
// like "Class 1 - Section A" (written by the classes route two-way sync)
// or a bare "Class 1". A student matches when the class label matches and
// the section matches when the entry names one.

import { HealthRepository } from "@/repositories/health.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { AuditService } from "./AuditService";
import { ValidationService } from "./ValidationService";
import { UpsertHealthSchema } from "@/validators/health";
import { HealthPersistenceMapper } from "@/lib/mappers/HealthPersistenceMapper";
import { SUPER_ADMIN_ROLES } from "@/lib/auth/rbac-guard";
import { formatClassLabel, cleanSectionName, sectionsMatch } from "@/lib/utils/formatClassLabel";
import { invalidateCache } from "@/lib/cache";
import type { IHealthRepository } from "@/interfaces/IHealthRepository";
import type { IHealthService } from "@/interfaces/IHealthService";
import type { StudentDocument } from "@/documents/StudentDocument";
import type { StaffDocument } from "@/documents/StaffDocument";
import type {
  HealthDirectoryEntry,
  HealthRecord,
  HealthRecordInput,
  TeacherHealthEntry,
} from "@/types/health";

const ADMIN_ROLES = new Set(["admin", "schoolAdmin", ...SUPER_ADMIN_ROLES]);

export class HealthService implements IHealthService {
  private audit: AuditService;
  private validation: ValidationService;

  constructor(
    private repo: IHealthRepository = new HealthRepository(),
    private studentRepo: StudentRepository = new StudentRepository(),
    private parentsRepo: ParentsRepository = new ParentsRepository(),
    private staffRepo: StaffRepository = new StaffRepository()
  ) {
    this.audit = new AuditService();
    this.validation = new ValidationService();
  }

  // ── Reads ──────────────────────────────────────────────────────────

  async getHealth(studentId: string, tenantId: string): Promise<HealthRecord | null> {
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student) return null;
    const doc = await this.repo.findByStudentId(studentId, tenantId);
    if (doc) {
      return HealthPersistenceMapper.toRecord(HealthPersistenceMapper.fromFirestore(doc));
    }
    // No stored record yet: seed the view from the student's flat fields
    // (bloodGroup / medicalConditions) so the directory and parent/teacher
    // views still show what the school already has on file.
    return this.seedFromStudent(student as unknown as StudentDocument & { id: string }, tenantId);
  }

  async listDirectory(tenantId: string): Promise<HealthDirectoryEntry[]> {
    const students = (await this.studentRepo.findAll(tenantId)) as unknown as (StudentDocument & {
      id: string;
    })[];
    const records = await this.repo.listByTenant(tenantId);
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const entries: HealthDirectoryEntry[] = students
      .filter((s) => !s.deleted)
      .map((s) => {
        const doc = byStudent.get(s.id);
        const record = doc
          ? HealthPersistenceMapper.toRecord(HealthPersistenceMapper.fromFirestore(doc))
          : this.seedFromStudent(s, tenantId);
        return {
          studentId: s.id,
          studentName: s.fullName || "Unnamed Student",
          classGrade: formatClassLabel(s.classGrade),
          section: cleanSectionName(s.section),
          rollNumber: s.rollNumber,
          hasRecord: Boolean(doc),
          bloodGroup: record?.bloodGroup,
          allergyCount: record?.allergies.length ?? 0,
          allergies: record?.allergies ?? [],
          chronicConditions: record?.chronicConditions ?? [],
          emergencyContacts: record?.emergencyContacts ?? [],
          updatedAt: record?.updatedAt,
        };
      });
    entries.sort(
      (a, b) =>
        a.classGrade.localeCompare(b.classGrade) ||
        a.section.localeCompare(b.section) ||
        Number(String(a.rollNumber || "").replace(/\D/g, "") || 0) -
          Number(String(b.rollNumber || "").replace(/\D/g, "") || 0)
    );
    return entries;
  }

  // ── Admin writes ───────────────────────────────────────────────────

  async upsertHealth(
    studentId: string,
    input: HealthRecordInput,
    tenantId: string,
    userId: string
  ): Promise<HealthRecord> {
    const parsed = this.validation.validateOrThrow(UpsertHealthSchema, input);
    const student = await this.studentRepo.findById(studentId, tenantId);
    if (!student) {
      throw new Error(`Student ${studentId} not found or unauthorized for tenant`);
    }
    const entity = HealthPersistenceMapper.fromDTO(parsed, studentId, tenantId);
    const document = HealthPersistenceMapper.toFirestore(entity, userId);
    await this.repo.saveForStudent(studentId, document, tenantId);
    await invalidateCache(`health:${tenantId}:${studentId}`);
    await this.audit.log({
      action: "health.upserted",
      userId,
      tenantId,
      entityId: studentId,
      entityType: "health_record",
      metadata: { bloodGroup: parsed.bloodGroup, allergyCount: parsed.allergies?.length ?? 0 },
    });
    const saved = await this.getHealth(studentId, tenantId);
    // getHealth re-reads the just-saved doc; it cannot be null here.
    return saved as HealthRecord;
  }

  async deleteHealth(studentId: string, tenantId: string, userId: string): Promise<void> {
    const existing = await this.repo.findByStudentId(studentId, tenantId);
    if (!existing) {
      throw new Error(`Health record for student ${studentId} not found`);
    }
    await this.repo.deleteForStudent(studentId, tenantId);
    await invalidateCache(`health:${tenantId}:${studentId}`);
    await this.audit.log({
      action: "health.deleted",
      userId,
      tenantId,
      entityId: studentId,
      entityType: "health_record",
    });
  }

  // ── Parent-scoped reads ────────────────────────────────────────────

  async getHealthForParent(userId: string, studentId: string, tenantId: string): Promise<HealthRecord | null> {
    if (!(await this.isParentOf(userId, studentId, tenantId))) {
      throw new Error("Access denied: this student is not your child");
    }
    return this.getHealth(studentId, tenantId);
  }

  async listHealthForParent(userId: string, tenantId: string): Promise<HealthRecord[]> {
    const childIds = await this.getChildIds(userId, tenantId);
    const out: HealthRecord[] = [];
    for (const childId of childIds) {
      const record = await this.getHealth(childId, tenantId);
      if (record) out.push(record);
    }
    return out;
  }

  // ── Teacher-scoped reads ───────────────────────────────────────────

  async getHealthForTeacher(teacherEmail: string, tenantId: string): Promise<TeacherHealthEntry[]> {
    const students = await this.getTeacherStudents(teacherEmail, tenantId);
    if (students.length === 0) return [];
    const records = await this.repo.findByStudentIds(
      students.map((s) => s.id),
      tenantId
    );
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const entries: TeacherHealthEntry[] = [];
    for (const s of students) {
      const doc = byStudent.get(s.id);
      const record = doc
        ? HealthPersistenceMapper.toRecord(HealthPersistenceMapper.fromFirestore(doc))
        : this.seedFromStudent(s, tenantId);
      entries.push({
        studentId: s.id,
        studentName: s.fullName || "Unnamed Student",
        classGrade: formatClassLabel(s.classGrade),
        section: cleanSectionName(s.section),
        rollNumber: s.rollNumber,
        bloodGroup: record?.bloodGroup,
        allergies: record?.allergies ?? [],
        chronicConditions: record?.chronicConditions ?? [],
        emergencyContacts: record?.emergencyContacts ?? [],
      });
    }
    return entries;
  }

  async getStudentHealthForTeacher(
    teacherEmail: string,
    studentId: string,
    tenantId: string
  ): Promise<TeacherHealthEntry> {
    const students = await this.getTeacherStudents(teacherEmail, tenantId);
    const student = students.find((s) => s.id === studentId);
    if (!student) {
      throw new Error("Access denied: this student is not in your classes");
    }
    const record = await this.getHealth(studentId, tenantId);
    return {
      studentId: student.id,
      studentName: student.fullName || "Unnamed Student",
      classGrade: formatClassLabel(student.classGrade),
      section: cleanSectionName(student.section),
      rollNumber: student.rollNumber,
      bloodGroup: record?.bloodGroup,
      allergies: record?.allergies ?? [],
      chronicConditions: record?.chronicConditions ?? [],
      emergencyContacts: record?.emergencyContacts ?? [],
    };
  }

  // ── Central scope check (used by the API routes) ───────────────────

  async canViewHealth(
    role: string,
    userId: string,
    userEmail: string | undefined,
    studentId: string,
    tenantId: string
  ): Promise<boolean> {
    if (ADMIN_ROLES.has(role)) return true;
    if (role === "parent") return this.isParentOf(userId, studentId, tenantId);
    if (role === "teacher") {
      if (!userEmail) return false;
      const students = await this.getTeacherStudents(userEmail, tenantId);
      return students.some((s) => s.id === studentId);
    }
    return false;
  }

  // ── Helpers ────────────────────────────────────────────────────────

  /**
   * Same lookup as ParentsService.resolveParentDoc (batch 2 item D):
   * new parent docs are stored under the Auth UID, but legacy records
   * carry the UID in `userId` under a different doc ID. Batch 4
   * item 3: HealthService lacked that fallback, so a legacy parent
   * could 403 on /parent/health while the rest of the portal worked.
   * Tenant-checked so another tenant's record never leaks.
   */
  private async resolveParentDoc(userId: string, tenantId: string) {
    const byId = await this.parentsRepo.findById(userId, tenantId);
    if (byId) return byId;
    const byUid = await this.parentsRepo.findByAuthUidOrEmail(userId);
    if (!byUid) return null;
    const docTenant = (byUid as any).tenantId ?? (byUid as any).schoolId;
    if (docTenant !== tenantId) return null;
    return byUid;
  }

  async isParentOf(userId: string, studentId: string, tenantId: string): Promise<boolean> {
    const parent = await this.resolveParentDoc(userId, tenantId);
    return parent?.studentIds?.includes(studentId) ?? false;
  }

  async getChildIds(userId: string, tenantId: string): Promise<string[]> {
    const parent = await this.resolveParentDoc(userId, tenantId);
    return parent?.studentIds || [];
  }

  /** Students in the teacher's assigned classes (empty when unassigned). */
  async getTeacherStudents(
    teacherEmail: string,
    tenantId: string
  ): Promise<(StudentDocument & { id: string })[]> {
    const staff = await this.staffRepo.findByEmail(tenantId, teacherEmail);
    if (!staff) return [];
    const staffWithLegacyAcademic = staff as StaffDocument & {
      academic?: { classesAssigned?: string[] };
    };
    const assigned: string[] =
      staffWithLegacyAcademic.academic?.classesAssigned ||
      staffWithLegacyAcademic.classesAssigned ||
      [];
    if (assigned.length === 0) return [];
    const students = (await this.studentRepo.findAll(tenantId)) as unknown as (StudentDocument & {
      id: string;
    })[];
    return students.filter((s) => !s.deleted && this.studentInAssignedClasses(s, assigned));
  }

  /**
   * Assigned entries look like "Class 1 - Section A" (classes-route sync)
   * or a bare "Class 1" (whole class). A student matches when the class
   * label matches and the section matches when the entry names one.
   */
  studentInAssignedClasses(
    student: StudentDocument & { id: string },
    assigned: string[]
  ): boolean {
    const studentClass = formatClassLabel(student.classGrade);
    const studentSection = cleanSectionName(student.section);
    return assigned.some((entry) => {
      const [classPart, sectionPart] = String(entry).split(/\s*-\s*section\s*/i);
      if (formatClassLabel(classPart) !== studentClass) return false;
      if (!sectionPart) return true;
      return sectionsMatch(sectionPart, studentSection);
    });
  }

  /**
   * Fallback record from the student's flat fields (bloodGroup /
   * medicalConditions / guardian contact), used until an admin saves a
   * full health record. Never writes anything.
   */
  private seedFromStudent(
    student: StudentDocument & { id: string },
    tenantId: string
  ): HealthRecord {
    const conditions = String(student.medicalConditions || "")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
    const emergencyContacts =
      student.guardianPhone || student.guardianName
        ? [
            {
              name: student.guardianName || "Guardian",
              relation: "Guardian",
              phone: student.guardianPhone || "",
            },
          ].filter((c) => c.phone)
        : [];
    return {
      id: student.id,
      studentId: student.id,
      tenantId,
      bloodGroup: student.bloodGroup || undefined,
      allergies: [],
      chronicConditions: conditions,
      vaccinations: [],
      emergencyContacts,
      seededFromStudent: true,
    };
  }
}
