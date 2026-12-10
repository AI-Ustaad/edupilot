// interfaces/ITenantRepository.ts
export interface ITenantRepository {
  bulkCreate(...args: any[]): Promise<any>;
  count(...args: any[]): Promise<any>;
  create(...args: any[]): Promise<any>;
  delete(...args: any[]): Promise<any>;
  exists(...args: any[]): Promise<any>;
  findActive(...args: any[]): Promise<any>;
  findAll(...args: any[]): Promise<any>;
  findById(...args: any[]): Promise<any>;
  findByPlan(...args: any[]): Promise<any>;
  listAll(...args: any[]): Promise<any>;
  paginate(...args: any[]): Promise<any>;
  softDelete(...args: any[]): Promise<any>;
  update(...args: any[]): Promise<any>;
  verifyTenantExists(tenantId: string): Promise<boolean>;
  restoreTenant(tenantId: string, data: Record<string, any>): Promise<void>;
  verifyUserTenantAssociation(userId: string, tenantId: string): Promise<boolean>;
  /** T11: merge-update the tenant profile document. */
  updateProfile(tenantId: string, data: Record<string, any>): Promise<void>;
}
