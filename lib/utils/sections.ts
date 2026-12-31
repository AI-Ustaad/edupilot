// lib/utils/sections.ts
//
// T8 — Sections from tenant data, not literals.
//
// Single source of truth for resolving the section list shown in the UI:
//   1. the tenant's published configuration — per-class sections, then
//      academic.sectionNames (via useSettings());
//   2. the tenant's `sections` collection rows (via useClasses()),
//      optionally restricted to one class;
//   3. only when neither exists, the neutral default ["A"], flagged with
//      isDefault so the UI can show that it is a default.
//
// The old code fell back to the literal ["A","B","C"] in ~9 places, so a
// tenant with sections ["A","B","C","D"] or ["Blue","Red"] still saw A/B/C.

import { formatClassLabel, normalizeSectionName } from "./formatClassLabel";

export { normalizeSectionName };

/** Neutral default — the only fallback allowed when a tenant has no section data. */
export const DEFAULT_SECTIONS: string[] = ["A"];

/** One row of the tenant's `sections` collection (what useClasses() returns). */
export interface ClassSectionRow {
  classGrade?: string;
  name?: string;
  className?: string;
  class?: string;
  sectionName?: string;
  section?: string;
}

function sortSections(sections: string[]): string[] {
  return [...sections].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}

function dedupeSections(names: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  for (const raw of names) {
    const name = normalizeSectionName(raw);
    if (name) seen.add(name);
  }
  // Audit 31 Dec 2026: legacy rows stored only the last letter of a
  // full section name ("TEST-AUDIT30Section" -> "N", pre-audit30
  // cleanSectionName). When the full name is also known and exactly
  // one full name ends with that letter, the letter is that section's
  // truncated twin — drop it so dropdowns offer the full name only.
  // sectionsMatch already treats the pair as the same section.
  const all = [...seen];
  const kept = all.filter((name) => {
    if (name.length !== 1) return true;
    const full = all.filter(
      (other) => other.length > 1 && other.toUpperCase().endsWith(name.toUpperCase())
    );
    return full.length !== 1;
  });
  return sortSections(kept);
}

/**
 * Audit 31: display name for a stored section value. A legacy
 * single-letter value ("N") resolves to the unique known full section
 * name ending with that letter ("TEST-AUDIT30Section"); anything else
 * is shown as stored (normalised). Used by Students Directory and the
 * Promote table, which rendered the raw stored letter.
 */
export function resolveSectionDisplayName(
  raw: string | undefined | null,
  knownSections: Array<string | undefined | null> = []
): string {
  const name = normalizeSectionName(raw);
  if (!name) return "";
  if (name.length > 1) return name;
  const full = [...new Set(
    knownSections
      .map((s) => normalizeSectionName(s))
      .filter((s) => s.length > 1 && s.toUpperCase().endsWith(name.toUpperCase()))
  )];
  return full.length === 1 ? full[0] : name;
}

/**
 * Distinct section names from the tenant's sections-collection rows,
 * optionally restricted to one class. Returns [] when there is no data
 * (callers decide the fallback via resolveSectionNames).
 */
export function extractSectionsFromClasses(
  rows: ClassSectionRow[] | undefined | null,
  classGrade?: string
): string[] {
  if (!rows || !Array.isArray(rows)) return [];
  const target = classGrade ? formatClassLabel(classGrade) : "";
  return dedupeSections(
    rows
      .filter((row) => !target || formatClassLabel(row.classGrade || row.name || row.className || row.class) === target)
      .map((row) => row.sectionName || row.section)
  );
}

export interface ResolveSectionsInput {
  classRows?: ClassSectionRow[] | undefined | null;
  configSectionNames?: Array<string | undefined | null> | undefined | null;
  /** Classes from the published config view model ({ name, sections }). */
  configClasses?: Array<{ name?: string; sections?: string[] }> | undefined | null;
  classGrade?: string;
}

export interface ResolvedSections {
  sections: string[];
  /** True only when the sections are the neutral default (no tenant data). */
  isDefault: boolean;
}

/**
 * Resolve the section list for a tenant.
 *
 * Precedence (T8): the tenant's published configuration wins — it is the
 * admin's explicit section list. GET /classes reconciles the sections
 * collection to the canonical 10x3 A/B/C matrix (see
 * SectionRepository.reconcileSectionMatrix), so class rows alone can carry
 * fabricated names that must never shadow the published config.
 *   1. per-class sections from the published config (when a class is given);
 *   2. the tenant-wide published academic.sectionNames;
 *   3. the sections collection rows (optionally for one class);
 *   4. only when none of those exist, the neutral default ["A"].
 */
export function resolveSectionNames(input: ResolveSectionsInput = {}): ResolvedSections {
  if (input.classGrade && input.configClasses) {
    const target = formatClassLabel(input.classGrade);
    const match = input.configClasses.find(
      (c) => formatClassLabel(c.name) === target
    );
    const perClass = dedupeSections(match?.sections ?? []);
    if (perClass.length > 0) return { sections: perClass, isDefault: false };
  }

  const fromConfig = dedupeSections(input.configSectionNames ?? []);
  const fromClassesForClass = input.classGrade
    ? extractSectionsFromClasses(input.classRows, input.classGrade)
    : [];
  // Audit 30 Dec 2026: tenant-wide config sections shadowed a custom
  // class's real section, so Promote never offered it and showed 0
  // eligible. When a class is selected, union its actual sections
  // (from the sections collection) with the configured names.
  if (fromClassesForClass.length > 0) {
    return {
      sections: dedupeSections([...fromClassesForClass, ...fromConfig]),
      isDefault: false,
    };
  }
  if (fromConfig.length > 0) return { sections: fromConfig, isDefault: false };

  const fromClasses = extractSectionsFromClasses(input.classRows, input.classGrade);
  if (fromClasses.length > 0) return { sections: fromClasses, isDefault: false };

  return { sections: [...DEFAULT_SECTIONS], isDefault: true };
}
