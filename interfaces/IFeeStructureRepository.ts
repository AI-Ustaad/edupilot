import type { FeeStructureDocument } from "@/documents/FeeStructureDocument";

export interface IFeeStructureRepository {
  getFeeStructures(tenantId: string): Promise<(FeeStructureDocument & { id: string })[]>;
  create(data: FeeStructureDocument, tenantId: string): Promise<string>;
  update(id: string, data: Partial<FeeStructureDocument>, tenantId: string): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
  softDelete(id: string, tenantId: string): Promise<void>;
  /** T11: batch upsert (merge) of fully-shaped fee-structure documents. */
  upsertFeeStructures(
    entries: Array<{ id: string; data: FeeStructureDocument }>
  ): Promise<void>;
  /** T11: create a default fee head unless one with that name exists. */
  ensureFeeHead(tenantId: string, name: string, currency: string): Promise<void>;
}
