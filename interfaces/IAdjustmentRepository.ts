import type { AdjustmentAssignment, AdjustmentDebt } from "@/types/adjustment";

export interface IAdjustmentRepository {
  createAssignment(data: Omit<AdjustmentAssignment, "id" | "createdAt">, tenantId: string): Promise<string>;
  updateAssignment(id: string, data: Partial<AdjustmentAssignment>, tenantId: string): Promise<void>;
  findAssignmentsByTenant(tenantId: string): Promise<(AdjustmentAssignment & { id: string })[]>;
  findDebtByTeacher(teacherId: string, tenantId: string): Promise<(AdjustmentDebt & { id: string }) | null>;
  findAllDebts(tenantId: string): Promise<(AdjustmentDebt & { id: string })[]>;
  upsertDebt(debt: Omit<AdjustmentDebt, "id">, tenantId: string): Promise<void>;
}
