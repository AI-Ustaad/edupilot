// hooks/useSections.ts
//
// T8 — Sections from tenant data, not literals.
//
// useSections(classGrade?) returns the tenant's real sections:
//   1. the `sections` collection rows via useClasses(), optionally
//      restricted to one class;
//   2. the published configuration's academic.sectionNames via useSettings();
//   3. only when neither exists, the neutral default ["A"] with
//      isDefault: true so the UI can show that it is a default.
//
// The old code fell back to the literal ["A","B","C"] (or A–E) in every
// consumer, so a tenant with ["A","B","C","D"] or ["Blue","Red"] still
// saw A/B/C.
import { useMemo } from "react";
import { useClasses } from "./useClasses";
import { useSettings } from "./useSettings";
import { resolveSectionNames, type ResolvedSections } from "@/lib/utils/sections";

export interface UseSectionsResult extends ResolvedSections {
  isLoading: boolean;
}

export const useSections = (classGrade?: string): UseSectionsResult => {
  const { data: classRows = [], isLoading: classesLoading } = useClasses();
  const { data: settings, isLoading: settingsLoading } = useSettings();

  const resolved = useMemo(
    () =>
      resolveSectionNames({
        classRows,
        configSectionNames: settings?.sectionNames,
        configClasses: settings?.classes,
        classGrade,
      }),
    [classRows, settings?.sectionNames, settings?.classes, classGrade]
  );

  return { ...resolved, isLoading: classesLoading || settingsLoading };
};
