// interfaces/IParentService.ts
import type { ParentEntity } from "@/entities/parent.entity";
import type { CreateParentDTO, UpdateParentDTO } from "@/dto";
import type { CreateParentAccountInput, ParentProfileView, ParentChildProfileView } from "@/services/parents.service";
import type { Student } from "@/types/student";
import type { PaginatedResult } from "@/types/api";

export interface IParentService {
  getParent(userId: string, tenantId: string): Promise<ParentEntity | null>;
  getChildren(userId: string, tenantId: string): Promise<Student[]>;
  getChildIds(userId: string, tenantId: string): Promise<string[]>;
  isParentOf(userId: string, studentId: string, tenantId: string): Promise<boolean>;
  // Batch 3 item 3: the signed-in parent's own profile (name/email/phone
  // + linked children), resolved from the session UID only.
  getOwnProfile(userId: string, tenantId: string): Promise<ParentProfileView | null>;
  // Batch 3 item 4: one linked child's profile; null for any student
  // not linked to this parent (route answers 404, no existence leak).
  getOwnChild(userId: string, studentId: string, tenantId: string): Promise<ParentChildProfileView | null>;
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
