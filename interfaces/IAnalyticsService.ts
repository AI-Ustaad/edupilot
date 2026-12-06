// interfaces/IAnalyticsService.ts
export interface TenantAnalytics {
  tenantId: string;
  name: string;
  students: number;
  staff: number;
  revenue: number;
  totalStudents?: number;
  totalStaff?: number;
  totalRevenue?: number;
  activeUsers?: number;
  trend?: any[];
  /** Month the fee figures below are scoped to, e.g. "November 2026". */
  feeMonth?: string;
  /** Fee months present in the tenant's records, newest first. */
  feeMonths?: string[];
  /** Selected month's fee figures (shared computeFeeSummary). */
  feesCollected?: number;
  feesPending?: number;
  feesGross?: number;
  feeRecords?: number;
}

export interface IAnalyticsService {
  getTenantAnalytics(tenantId: string, month?: string): Promise<TenantAnalytics>;
  getAllTenantsAnalytics(): Promise<TenantAnalytics[]>;
}
