// lib/tenant/tenant-display.ts
//
// T6 — single place that resolves a tenant's display identity (school
// name / city / type / board) from stored data. No school name, city,
// board or curriculum may appear here as a literal: the source of truth
// is the tenant document, then the published configuration. When neither
// has a name, the neutral fallback "Your School" is returned — never a
// real school's name, and never a name guessed from the tenantId.
// Reads only; never throws (callers rendering a page or a PDF must not
// fail because the tenant doc could not be read).
import { TenantRepository } from "@/repositories/tenant.repository";
import { ConfigurationRepository } from "@/repositories/configuration.repository";

export interface SchoolDisplay {
  name: string;
  city?: string;
  type?: string;
  board?: string;
}

export const DEFAULT_SCHOOL_DISPLAY: SchoolDisplay = { name: "Your School" };

type TenantLookup = Pick<TenantRepository, "findById">;
type ConfigLookup = Pick<ConfigurationRepository, "getConfiguration">;

export interface TenantDisplayDeps {
  tenantRepo?: TenantLookup;
  configRepo?: ConfigLookup;
}

function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export async function resolveSchoolDisplay(
  tenantId: string,
  deps: TenantDisplayDeps = {}
): Promise<SchoolDisplay> {
  try {
    const tenantRepo = deps.tenantRepo ?? new TenantRepository();
    let tenant: Awaited<ReturnType<TenantLookup["findById"]>> | null = null;
    try {
      tenant = await tenantRepo.findById(tenantId, tenantId);
    } catch {
      tenant = null;
    }
    if (tenant) {
      const record = tenant as unknown as Record<string, unknown>;
      const name = clean(record.name) ?? clean(record.schoolName);
      if (name) {
        return {
          name,
          city: clean(record.city),
          type: clean(record.type),
          board: clean(record.boardName),
        };
      }
    }

    const configRepo = deps.configRepo ?? new ConfigurationRepository();
    let config: Awaited<ReturnType<ConfigLookup["getConfiguration"]>> | null = null;
    try {
      config = await configRepo.getConfiguration(tenantId);
    } catch {
      config = null;
    }
    const schoolName = clean(config?.school?.name);
    if (schoolName) {
      return {
        name: schoolName,
        type: clean(config?.school?.type),
        board: clean(config?.school?.boardName),
      };
    }
  } catch {
    // Fall through to the neutral default below.
  }
  return { ...DEFAULT_SCHOOL_DISPLAY };
}
