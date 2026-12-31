/**
 * lib/utils/formatClassLabel.ts
 *
 * Single source of truth for class label formatting.
 * Eliminates duplicate prefixes such as "Class Class 7", "Class Grade 10", "Grade 10", "Class9", etc.
 */
export function formatClassLabel(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return "";
  const str = String(raw).trim();
  if (!str) return "";

  // Strip compound section suffix if accidentally included (e.g. "Class 10 - Section A" or "CLASS 10 - SECTION A")
  let classPart = str;
  if (classPart.includes(" - ") || classPart.toUpperCase().includes("SECTION")) {
    const split = classPart.split(/-\s*section/i)[0].split(/\s+section\s+/i)[0].trim();
    if (split) classPart = split;
  }

  // Strip all leading "class", "grade", or compound prefixes (case-insensitive, optional whitespace)
  // e.g. "Class Grade 10", "Grade 10", "Class Class 9", "classgrade 8"
  const cleaned = classPart
    .replace(/^((class|grade)\s*)+/gi, "")
    .trim();

  // If the string was just "Class" or "Grade", return "Class"
  if (!cleaned) return "Class";

  return `Class ${cleaned}`;
}

/**
 * Audit 30 Dec 2026: this used to reduce every section name to its last
 * letter ("Green" -> "N", "TEST-AUDIT30Section" -> "N"), so full section
 * names displayed as "Section N" and dropdown values no longer matched
 * the stored names — results/promotion/syllabus filters returned empty
 * for custom sections. It now PRESERVES the full name (same rules as
 * normalizeSectionName, with the neutral "A" default for missing input).
 * Kept under the old name so every existing call site is fixed at once;
 * new code should prefer normalizeSectionName / sectionsMatch.
 */
export function cleanSectionName(raw: string | undefined | null): string {
  return normalizeSectionName(raw) || "A";
}

/** Loose comparison key: case/space/punctuation-insensitive. Legacy
 * records whose spaces were stripped while typing
 * ("TEST-AUDIT30Section") still match the spaced name. */
export function looseNameKey(raw: string | undefined | null): string {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Do two stored section values mean the same section?
 * Exact (normalised) match, loose match (spaces/punctuation), or the
 * legacy single-letter form produced by the old cleanSectionName
 * (student.section "N" for section "Green"). The legacy arm only
 * applies when one side is a single letter.
 */
export function sectionsMatch(
  a: string | undefined | null,
  b: string | undefined | null
): boolean {
  const na = normalizeSectionName(a);
  const nb = normalizeSectionName(b);
  if (!na || !nb) return false;
  if (na.toLowerCase() === nb.toLowerCase()) return true;
  if (looseNameKey(na) === looseNameKey(nb)) return true;
  const legacy = (short: string, full: string) =>
    short.length === 1 && full.length > 1 && full.toUpperCase().endsWith(short.toUpperCase());
  return legacy(na, nb) || legacy(nb, na);
}

/**
 * T8 — Normalise a section name while PRESERVING multi-character names.
 *
 * This function strips a leading "Section" prefix and compound
 * "Class N - Section X" suffixes, uppercases single letters, and otherwise
 * returns the stored name verbatim. Returns "" for missing input so callers
 * can tell "no data" apart from the neutral default "A".
 */
export function normalizeSectionName(raw: string | undefined | null): string {
  if (!raw) return "";
  const str = String(raw).trim().replace(/^(section\s*)+/gi, "").trim();
  if (!str) return "";
  // Compound "Class 10 - Section A" -> "A"; plain "Blue" stays "Blue".
  const parts = str.split(/\s*-\s*section\s*/i);
  const last = (parts[parts.length - 1] || "").trim();
  if (!last) return "";
  return last.length === 1 ? last.toUpperCase() : last;
}

/**
 * Deduplicate and sort class items in natural numeric order (Class 1, Class 2, ... Class 10).
 */
export function extractUniqueClasses(items: any[] | undefined | null): string[] {
  if (!items || !Array.isArray(items)) return [];
  const set = new Set<string>();
  for (const item of items) {
    const raw = typeof item === "string"
      ? item
      : (item?.classGrade || item?.className || item?.name || item?.class || "");
    const formatted = formatClassLabel(raw);
    if (formatted) {
      set.add(formatted);
    }
  }

  // Total order: numeric classes first in numeric order, non-numeric
  // labels (e.g. "Class TEST Class") last alphabetically. The old
  // comparator mixed numeric subtraction with localeCompare depending on
  // the pair, which is not a consistent ordering — with a non-numeric
  // label in the set the dropdown order depended on API row order, so
  // the syllabus filter options did not reliably start at Class 1
  // (12 Dec 2026 audit: selecting the Class 1 position landed on
  // Class 9, reproduced twice).
  return Array.from(set).sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ""), 10);
    const numB = parseInt(b.replace(/\D/g, ""), 10);
    const aNumeric = !isNaN(numA);
    const bNumeric = !isNaN(numB);
    if (aNumeric && bNumeric) return numA - numB;
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });
}

/**
 * Canonical 11 subjects for Pakistan PCTB / SNC school curriculum.
 */
export const CANONICAL_SUBJECTS = [
  "English",
  "Urdu",
  "Mathematics",
  "General Science",
  "Social Studies",
  "Computer Science",
  "Islamiyat",
  "Physics",
  "Chemistry",
  "Biology",
  "Pakistan Studies"
];

/**
 * Standardize subject names (e.g. Science -> General Science, Islamiat -> Islamiyat, Math -> Mathematics).
 */
export function canonicalizeSubject(raw: string | undefined | null): string {
  if (!raw) return "";
  const s = String(raw).trim();
  const lower = s.toLowerCase();

  if (lower === "science" || lower === "general science" || lower === "gen science" || lower === "gen. science") {
    return "General Science";
  }
  if (lower === "islamiat" || lower === "islamiyat" || lower === "islamiayat" || lower === "islamic studies") {
    return "Islamiyat";
  }
  if (lower === "math" || lower === "mathematics" || lower === "maths") {
    return "Mathematics";
  }
  if (lower === "pakistan studies" || lower === "pak studies" || lower === "pak study") {
    return "Pakistan Studies";
  }
  if (lower === "social studies" || lower === "social study" || lower === "s.st") {
    return "Social Studies";
  }
  if (lower === "computer science" || lower === "computer") {
    return "Computer Science";
  }

  const match = CANONICAL_SUBJECTS.find(c => c.toLowerCase() === lower);
  return match || s;
}

/**
 * Deduplicate and canonicalize subject list so ONLY the 11 canonical subjects appear without duplicates.
 */
export function deduplicateSubjects(list?: string[] | null): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  // Seed canonical 11 subjects
  for (const sub of CANONICAL_SUBJECTS) {
    const key = sub.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(sub);
    }
  }

  // If list has any non-canonical custom subject, append if unique
  if (Array.isArray(list)) {
    for (const item of list) {
      if (!item) continue;
      const canonical = canonicalizeSubject(item);
      const key = canonical.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(canonical);
      }
    }
  }

  return result;
}

/**
 * Canonical Exam Term Normalization.
 * Standardizes to: "Final Exams", "1st Term", "2nd Term".
 * Defaults legacy or missing terms to "Final Exams".
 */
export function normalizeTerm(raw?: string | null): string {
  const t = (raw || "").trim().toLowerCase();
  if (!t || t.includes("final")) return "Final Exams";
  if (t.includes("1st") || t.includes("first")) return "1st Term";
  if (t.includes("2nd") || t.includes("second")) return "2nd Term";
  return raw?.trim() || "Final Exams";
}



/**
 * Shared class+section label resolver (Phase B polish, item 5).
 *
 * One place decides how "class 1, section A" is written — "Class 1-A" —
 * so parent dashboard/fees/attendance/results stop showing bare "Class 1"
 * while homework/assignments/timetable show "Class 1-A". Handles the stored
 * variants seen across collections: classGrade "Class 1" or "1" or already
 * "Class 1-A" / "1 - A"; section "A", "Section A", or a custom name ("Blue").
 *
 * Honest fallback: no section stored -> just "Class 1" (never invents a
 * section); no class stored -> "" so callers keep their own N/A placeholder.
 */
export function formatClassSectionLabel(
  classGrade: string | number | undefined | null,
  section?: string | number | undefined | null
): string {
  if (classGrade === undefined || classGrade === null) return "";
  let rawClass = String(classGrade).trim();
  if (!rawClass) return "";

  let sec = normalizeSectionName(section === undefined || section === null ? "" : String(section));

  // classGrade already carrying its section: "Class 1-A", "1-A", "Class 1 - A".
  // Only split when the class part ends in a digit, so names like
  // "Pre-Primary" are left alone.
  const compound = rawClass.match(/^(.*\d)\s*-\s*([A-Za-z][A-Za-z ]*)$/);
  if (compound) {
    rawClass = compound[1].trim();
    if (!sec) sec = normalizeSectionName(compound[2]);
  }

  const base = formatClassLabel(rawClass);
  if (!base) return "";
  if (!sec) return base;
  if (base.toLowerCase().endsWith(`-${sec.toLowerCase()}`)) return base;
  return `${base}-${sec}`;
}
