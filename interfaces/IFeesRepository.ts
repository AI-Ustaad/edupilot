// interfaces/IFeesRepository.ts
import type { FeeDocument } from "@/documents/FeeDocument";

/** One Firestore batch operation for FeesRepository.applyBatch [T11]. */
export type FeeBatchOperation =
  | { op: "set"; id: string; data: Record<string, unknown> }
  | { op: "update"; id: string; data: Record<string, unknown> }
  | { op: "delete"; id: string };

export interface IFeesRepository {
  bulkCreate(...args: any[]): Promise<any>;
  count(...args: any[]): Promise<any>;
  create(...args: any[]): Promise<any>;
  delete(...args: any[]): Promise<any>;
  exists(...args: any[]): Promise<any>;
  findAll(...args: any[]): Promise<any>;
  findById(...args: any[]): Promise<any>;
  findByStudent(...args: any[]): Promise<any>;
  findWithFilters(...args: any[]): Promise<any>;
  getRecentPayments(...args: any[]): Promise<any>;
  getTotalRevenue(...args: any[]): Promise<any>;
  paginate(...args: any[]): Promise<any>;
  save(...args: any[]): Promise<any>;
  softDelete(...args: any[]): Promise<any>;
  update(...args: any[]): Promise<any>;
  /** T11: raw fee documents for one tenant (tenantId-only query). */
  listRawByTenant(tenantId: string): Promise<(FeeDocument & { id: string })[]>;
  /** T11: all fee documents for one student of one tenant. */
  findByTenantAndStudent(tenantId: string, studentId: string): Promise<(FeeDocument & { id: string })[]>;
  /** T11: apply collected fee writes as one Firestore batch. */
  applyBatch(tenantId: string, ops: FeeBatchOperation[]): Promise<void>;
  /** T11: update every fee doc of one student (cascade helper). */
  updateByStudent(tenantId: string, studentId: string, patch: Record<string, unknown>): Promise<number>;
}
