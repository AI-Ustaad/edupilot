// interfaces/IParentService.ts
import type { ParentEntity } from "@/entities/parent.entity";
import type { CreateParentDTO, UpdateParentDTO } from "@/dto";
import type { CreateParentAccountInput } from "@/services/parents.service";
import type { Student } from "@/types/student";
import type { PaginatedResult } from "@/types/api";

export interface IParentService {
  getParent(userId: string, tenantId: string): Promise<ParentEntity | null>;
  getChildren(userId: string, tenantId: string): Promise<Student[]>;
  getChildIds(userId: string, tenantId: string): Promise<string[]>;
  isParentOf(userId: string, studentId: string, tenantId: string): Promise<boolean>;
  createParent(data: CreateParentDTO, tenantId: string, userId: string): Promise<string>;
  // F1: atomic account creation — Auth user + parent doc + users profile,
  // with rollback and orphan-adoption. See ParentsService.createParentAccount.
  createParentAccount(data: CreateParentAccountInput, tenantId: string, createdBy: string): Promise<string>;
  updateParent(userId: string, data: UpdateParentDTO, tenantId: string, updatedBy: string): Promise<void>;
  // Item 9: admin sets a new password for an existing parent portal
  // account in their own tenant (see ParentsService.resetParentPassword).
  resetParentPassword(parentId: string, newPassword: string, tenantId: string, resetBy: string): Promise<void>;
  deleteParent(parentId: string, tenantId: string, userId: string, options?: { revokeAuth?: boolean }): Promise<void>;
  paginate(tenantId: string, page: number, limit: number): Promise<PaginatedResult<ParentEntity>>;
}
