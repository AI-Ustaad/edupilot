// services/AuditService.ts
import { AuditRepository } from "@/repositories/audit.repository";
import { logger } from "@/lib/logger/logger";
import type { IAuditService } from "@/interfaces/IAuditService";

export interface AuditLogEntry {
  action: string;
  userId: string;
  tenantId: string;
  entityId?: string;
  entityType?: string;
  metadata?: any;
}

export class AuditService implements IAuditService {
  private auditRepo: AuditRepository;

  constructor(auditRepo?: AuditRepository) {
    this.auditRepo = auditRepo ?? new AuditRepository();
  }
  async log(entry: AuditLogEntry): Promise<void> {
    try {
      await this.auditRepo.create(entry, entry.tenantId);
    } catch (err) {
      logger.error("[AuditService] Failed to write audit log:", { metadata: { error: err } });
    }
  }

  async queryByTenant(
    tenantId: string,
    options?: { limit?: number; action?: string; entityType?: string }
  ) {
    try {
      return await this.auditRepo.findByTenant(tenantId, options);
    } catch (err) {
      logger.error("[AuditService] Failed to query audit logs:", { metadata: { error: err } });
      return [];
    }
  }
}

/**
 * Server-side audit search (10 Dec 2026 re-audit #46).
 *
 * The Audit Center used to fetch only the latest 100 records and filter
 * them in the browser, so a search could never return a match older than
 * the 100-window: "behavior" returned 5 although 8 behavior records
 * exist. The search now runs on the server over a wider window (see the
 * /api/v1/audit route), across every field the page advertises — action,
 * user, email, entity — PLUS the metadata payload, so a record whose
 * match lives only in metadata (e.g. a behavior note) is found too.
 * Case-insensitive substring match, same semantics as the old client
 * filter, so results are a superset of what the old search returned.
 */
export function matchesAuditSearch(log: any, term: string): boolean {
  const needle = (term || "").toLowerCase().trim();
  if (!needle) return true;
  const fields = [
    log?.action,
    log?.userId,
    log?.userName,
    log?.userEmail,
    log?.userRole,
    log?.entityType,
    log?.entityId,
  ];
  for (const field of fields) {
    if (typeof field === "string" && field.toLowerCase().includes(needle)) {
      return true;
    }
  }
  if (log?.metadata !== undefined && log?.metadata !== null) {
    try {
      if (JSON.stringify(log.metadata).toLowerCase().includes(needle)) {
        return true;
      }
    } catch {
      // Unserializable metadata must never break the search.
    }
  }
  return false;
}
