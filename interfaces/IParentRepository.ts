// interfaces/IParentRepository.ts
import type { ParentDocument } from "@/documents/ParentDocument";
import type { PaginatedResult } from "@/types/api";

export interface IParentRepository {
  findAll(tenantId: string): Promise<(ParentDocument & { id: string })[]>;
  findById(id: string, tenantId: string): Promise<(ParentDocument & { id: string }) | null>;
  create(data: Omit<ParentDocument, 'id' | 'createdAt' | 'updatedAt'>, tenantId: string): Promise<string>;
  save(document: ParentDocument, tenantId: string): Promise<ParentDocument>;
  // Persist under an explicit document ID (the parent's Firebase Auth UID),
  // so read paths that look the parent up by Auth UID find the document.
  setWithId(id: string, data: Omit<ParentDocument, 'id' | 'createdAt' | 'updatedAt'>, tenantId: string): Promise<void>;
  // F1-residual: tenant-agnostic lookup by Auth UID / email, for login-time
  // provisioning of a missing users profile. Null when no parent record exists.
  findByAuthUidOrEmail(uid: string, email?: string): Promise<(ParentDocument & { id: string }) | null>;
  update(id: string, document: Partial<ParentDocument>, tenantId: string): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
  count(tenantId: string): Promise<number>;
  exists(id: string, tenantId: string): Promise<boolean>;
  paginate(
    tenantId: string,
    page: number,
    limit: number,
    orderBy?: string,
    direction?: "asc" | "desc"
  ): Promise<PaginatedResult<ParentDocument>>;
}
