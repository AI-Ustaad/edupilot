// interfaces/IHealthRepository.ts
import type { HealthRecordDocument } from "@/documents/HealthRecordDocument";

export interface IHealthRepository {
  findByStudentId(studentId: string, tenantId: string): Promise<(HealthRecordDocument & { id: string }) | null>;
  saveForStudent(
    studentId: string,
    data: Omit<HealthRecordDocument, "id" | "createdAt" | "updatedAt">,
    tenantId: string
  ): Promise<void>;
  listByTenant(tenantId: string): Promise<(HealthRecordDocument & { id: string })[]>;
  findByStudentIds(studentIds: string[], tenantId: string): Promise<(HealthRecordDocument & { id: string })[]>;
  deleteForStudent(studentId: string, tenantId: string): Promise<void>;
  findById(...args: any[]): Promise<any>;
  delete(...args: any[]): Promise<any>;
}
