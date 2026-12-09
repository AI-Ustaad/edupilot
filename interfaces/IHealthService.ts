// interfaces/IHealthService.ts
import type { HealthDirectoryEntry, HealthRecord, HealthRecordInput, TeacherHealthEntry } from "@/types/health";

export interface IHealthService {
  /** Full record for one student (admin read, or after a scope check). */
  getHealth(studentId: string, tenantId: string): Promise<HealthRecord | null>;
  /** Admin create/update (upsert, one record per student). */
  upsertHealth(studentId: string, input: HealthRecordInput, tenantId: string, userId: string): Promise<HealthRecord>;
  /** Admin delete. */
  deleteHealth(studentId: string, tenantId: string, userId: string): Promise<void>;
  /** Admin directory: every student with their health summary. */
  listDirectory(tenantId: string): Promise<HealthDirectoryEntry[]>;
  /** Parent-scoped read: own child only — throws 403 otherwise. */
  getHealthForParent(userId: string, studentId: string, tenantId: string): Promise<HealthRecord | null>;
  /** Parent-scoped read: all of the parent's own children. */
  listHealthForParent(userId: string, tenantId: string): Promise<HealthRecord[]>;
  /** Teacher-scoped read: essential info for students in their classes. */
  getHealthForTeacher(teacherEmail: string, tenantId: string): Promise<TeacherHealthEntry[]>;
  /** Teacher-scoped single read — throws 403 outside their classes. */
  getStudentHealthForTeacher(teacherEmail: string, studentId: string, tenantId: string): Promise<TeacherHealthEntry>;
  /** Central scope check used by the API routes. */
  canViewHealth(role: string, userId: string, userEmail: string | undefined, studentId: string, tenantId: string): Promise<boolean>;
}
