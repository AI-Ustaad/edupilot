// interfaces/IUserRepository.ts
export interface IUserRepository {
  create(...args: any[]): Promise<any>;
  findAllByTenant(...args: any[]): Promise<any>;
  findByUidWithFallback(...args: any[]): Promise<any>;
  updateRole(...args: any[]): Promise<any>;
  updatePhone(uid: string, phone: string): Promise<void>;
  ensureTenantAssociation(uid: string, tenantId: string): Promise<boolean>;
  /** T11: raw user documents for one tenant (tenantId-only query). */
  listRawByTenant(...args: any[]): Promise<any>;
}
