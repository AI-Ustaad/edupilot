// interfaces/IMaintenanceRepository.ts
// T11: the admin maintenance cleanup tool reads/deletes test data across
// many collections. Rather than one repository per collection for a tool
// that is disabled unless ENABLE_ADMIN_MAINTENANCE=true, a single
// maintenance repository centralises the Firestore access behind this
// interface. Documents are returned in their Firestore shape
// ({ id, data() }) so the caller's predicates are unchanged.
export interface MaintenanceDoc {
  id: string;
  data: () => Record<string, unknown>;
}

export interface IMaintenanceRepository {
  listByTenant(collection: string, tenantId: string): Promise<MaintenanceDoc[]>;
  deleteDoc(collection: string, id: string): Promise<void>;
  findUsersByEmail(email: string): Promise<MaintenanceDoc[]>;
}
