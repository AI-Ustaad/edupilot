// lib/mappers/academic.mapper.ts
import { MasterSchoolConfiguration } from "@/types/configuration";
import { normalizeSectionName } from "@/lib/utils/formatClassLabel";

/** Normalise a stored section list: dedupe, preserve custom names (T8), sort. */
function cleanSectionList(names: unknown): string[] {
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  for (const name of names) {
    const section = normalizeSectionName(typeof name === "string" ? name : null);
    if (section) seen.add(section);
  }
  return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}

export function mapAcademic(config: MasterSchoolConfiguration) {
  const classes = config.academic?.classes || [];
  // T8: sections come from the tenant's published configuration — the
  // tenant-wide academic.sectionNames, or real per-class sections where a
  // class defines its own. The old literal ["A","B","C"] fallback invented
  // sections a tenant never configured; the only fallback now is the
  // neutral default ["A"] when no section data exists at all.
  const tenantSections = cleanSectionList(config.academic?.sectionNames);
  const mappedClasses = classes.map(c => {
    const classSecs = cleanSectionList(c.sections);
    return {
      id: c.id || c.name,
      name: c.name,
      sections: classSecs.length > 0 ? classSecs : tenantSections,
    };
  });
  const perClassUnion = cleanSectionList(classes.flatMap(c => c.sections ?? []));
  const sections =
    tenantSections.length > 0
      ? tenantSections
      : perClassUnion.length > 0
        ? perClassUnion
        : ["A"];
  const finalClasses = mappedClasses.map(c => ({
    ...c,
    sections: c.sections.length > 0 ? c.sections : sections,
  }));
  // Audit 30 Dec 2026: dedupe near-duplicate subjects (case/space
  // variants) so deleting one chip cannot leave an identical twin.
  const subjectByKey = new Map<string, string>();
  for (const raw of config.academic?.subjects || []) {
    const name = String(typeof raw === "string" ? raw : (raw as any)?.name || "")
      .trim()
      .replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase().replace(/\s+/g, "");
    const existing = subjectByKey.get(key);
    // Prefer the spaced variant ("TEST Subject" over "TESTSubject").
    if (!existing || (!existing.includes(" ") && name.includes(" "))) {
      subjectByKey.set(key, name);
    }
  }
  const subjects = Array.from(subjectByKey.values());

  return {
    levels: config.academic?.levels || [],
    classes: finalClasses,
    sectionNames: sections,
    subjects: subjects,
    classCount: classes.length,
    subjectCount: subjects.length,
    sectionCount: sections.length,
    classSummary: `${classes.length} Classes`,

    // 🚀 FIX: Map requiredLabs and requiredTeachers from config
    requiredLabs: config.academic?.requiredLabs || [],
    requiredTeachers: config.academic?.requiredTeachers || {},
  };
}
