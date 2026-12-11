// types/api.ts
export interface TenantContext {
  tenantId: string;
  user: {
    uid: string;
    email: string;
    role: string;
    tenantId: string;
  };
}

export interface APIResponse<T = any> {
  success: boolean;
  message: string;
  data?: T;
  errors?: any[];
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
  traceId?: string;
  processingTime?: number;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
  /**
   * Staff directory label counts (11 Dec 2026): the "(N active, M on
   * leave)" sub-heading must come from the SAME filtered set as the rows
   * in this response. It used to read a separate analytics query, which
   * could lag the list after a delete ("(10 active)" over 9 rows).
   */
  active?: number;
  onLeave?: number;
}