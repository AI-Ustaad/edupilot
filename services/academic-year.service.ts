// services/academic-year.service.ts
// T2: the academic year has ONE source of truth — the tenant's own stored
// records. findAll() returns exactly what is stored: it never injects,
// overrides or rewrites records. getCurrentAcademicYear() prefers the stored
// isCurrent record and otherwise derives the year from today's date (April
// session start) WITHOUT writing anything.
import { AcademicYearRepository } from "@/repositories/academic-year.repository";
import type { IAcademicYearRepository } from "@/interfaces/IAcademicYearRepository";
import type { AcademicYear } from "@/repositories/academic-year.repository";
import { deriveAcademicYearName, normalizeAcademicYearName } from "@/lib/utils/academic-year";

export interface CurrentAcademicYear {
  id: string | null;
  name: string;
  startDate: string;
  endDate: string;
  source: "record" | "derived";
}

function toDateString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const maybeTimestamp = value as { toDate?: unknown; _seconds?: unknown };
    if (typeof maybeTimestamp.toDate === "function") {
      return (maybeTimestamp.toDate as () => Date)().toISOString().slice(0, 10);
    }
    if (typeof maybeTimestamp._seconds === "number") {
      return new Date(maybeTimestamp._seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return value == null ? "" : String(value);
}

export class AcademicYearService {
  private repository: IAcademicYearRepository;

  constructor(repository?: IAcademicYearRepository) {
    this.repository = repository ?? new AcademicYearRepository();
  }

  /** The tenant's real records only — sorted current-first, then newest first. */
  async findAll(tenantId: string): Promise<(AcademicYear & { id: string })[]> {
    const records = await this.repository.findAllByTenant(tenantId);
    const ayList = records ? [...records] : [];

    ayList.sort((a, b) => {
      if (a.isCurrent && !b.isCurrent) return -1;
      if (!a.isCurrent && b.isCurrent) return 1;
      return (toDateString(b.startDate) || "").localeCompare(toDateString(a.startDate) || "");
    });

    return ayList;
  }

  /** The stored current record for this tenant, or null. */
  async findCurrent(tenantId: string): Promise<(AcademicYear & { id: string }) | null> {
    if (typeof (this.repository as { findCurrent?: unknown }).findCurrent === "function") {
      return (this.repository as IAcademicYearRepository & {
        findCurrent: (tenantId: string) => Promise<(AcademicYear & { id: string }) | null>;
      }).findCurrent(tenantId);
    }
    const records = await this.repository.findAllByTenant(tenantId);
    // Dual-current legacy data: latest startDate wins, deterministically
    // (mirrors AcademicYearRepository.findCurrent).
    const currents = (records || []).filter((r) => r.isCurrent);
    currents.sort(
      (a, b) =>
        toDateString(b.startDate).localeCompare(toDateString(a.startDate)) ||
        toDateString(b.endDate).localeCompare(toDateString(a.endDate)) ||
        a.id.localeCompare(b.id)
    );
    return currents[0] ?? null;
  }

  /**
   * The tenant's current academic year. Uses the stored isCurrent record when
   * one exists (source "record"); otherwise derives the year from today's
   * date (source "derived") without writing anything.
   */
  async getCurrentAcademicYear(tenantId: string): Promise<CurrentAcademicYear> {
    const current = await this.findCurrent(tenantId);
    if (current) {
      return {
        id: current.id,
        name: normalizeAcademicYearName(current.name) ?? current.name,
        startDate: toDateString(current.startDate),
        endDate: toDateString(current.endDate),
        source: "record",
      };
    }

    const name = deriveAcademicYearName(new Date());
    const startYear = Number(name.slice(0, 4));
    return {
      id: null,
      name,
      startDate: `${startYear}-04-01`,
      endDate: `${startYear + 1}-03-31`,
      source: "derived",
    };
  }

  async findById(id: string, tenantId: string): Promise<(AcademicYear & { id: string }) | null> {
    return this.repository.findById(id, tenantId);
  }

  async create(data: AcademicYear, tenantId: string, userId: string): Promise<string> {
    // Single-current is enforced atomically inside
    // AcademicYearRepository.create: a year created with isCurrent=true
    // unsets isCurrent on all other years for the tenant in the same
    // batch commit. (The old unset-all -> create -> set-current sequence
    // left the tenant with NO current year if the create failed.)
    return this.repository.create(data, tenantId);
  }
}
