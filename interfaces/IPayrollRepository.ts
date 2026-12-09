// interfaces/IPayrollRepository.ts
// T11: the `payroll` collection lives here, not in PayrollService.
export interface PayrollEntry {
  id: string;
  staffId: string;
  status?: string;
  basicSalary?: number;
  allowances?: Array<{ title: string; amount: number }>;
  deductions?: Array<{ title: string; amount: number }>;
  paymentMethod?: string;
  paidAt?: string | null;
  paidBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface IPayrollRepository {
  findByTenantAndMonth(tenantId: string, month: string): Promise<PayrollEntry[]>;
  findById(docId: string): Promise<PayrollEntry | null>;
  /** Merge-write one payroll document (set with merge — identical stored state to the old update/set paths). */
  save(docId: string, data: Record<string, unknown>): Promise<void>;
  /** Merge-write many payroll documents in one batch. */
  saveBatch(entries: Array<{ id: string; data: Record<string, unknown> }>): Promise<void>;
}
