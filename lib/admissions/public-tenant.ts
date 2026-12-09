// lib/admissions/public-tenant.ts
//
// The public admissions portal has no signed-in user, so there is no
// session to resolve a tenant from. The portal is bound to ONE school by
// operator configuration: ADMISSIONS_TENANT_ID (Vercel env var).
//
// Fail closed: when the variable is unset (or names no tenant), the
// public endpoints answer 503 "not configured" instead of guessing a
// tenant — inventing a tenant ID would break tenant isolation (see
// TenantResolver's own fail-closed rule).
import { TenantRepository } from "@/repositories/tenant.repository";

export function getPublicAdmissionsTenantId(): string | null {
  const id = process.env.ADMISSIONS_TENANT_ID?.trim();
  return id ? id : null;
}

/**
 * Resolve the configured public tenant, verifying the tenant document
 * exists. Returns null when unconfigured or unknown — callers answer 503.
 */
export async function resolvePublicAdmissionsTenant(): Promise<{
  tenantId: string;
  schoolName: string;
} | null> {
  const tenantId = getPublicAdmissionsTenantId();
  if (!tenantId) return null;
  try {
    const tenantRepo = new TenantRepository();
    const tenant = await tenantRepo.findById(tenantId, tenantId);
    if (!tenant) return null;
    const schoolName =
      (tenant as any)?.name || (tenant as any)?.schoolName || "Our School";
    return { tenantId, schoolName };
  } catch {
    return null;
  }
}
