/**
 * __tests__/lib/utils/sections.test.ts
 *
 * T8: sections come from tenant data, not the literal ["A","B","C"].
 * The pure resolver prefers the sections collection rows (via useClasses),
 * then the published configuration's academic.sectionNames, and only then
 * the neutral default ["A"] — flagged with isDefault so the UI can say so.
 */
import {
  normalizeSectionName,
  extractSectionsFromClasses,
  resolveSectionNames,
  DEFAULT_SECTIONS,
} from "@/lib/utils/sections";

describe("normalizeSectionName (T8)", () => {
  it("uppercases a single letter", () => {
    expect(normalizeSectionName("a")).toBe("A");
    expect(normalizeSectionName("B")).toBe("B");
  });

  it("preserves multi-character section names verbatim (Blue/Red)", () => {
    expect(normalizeSectionName("Blue")).toBe("Blue");
    expect(normalizeSectionName("Red")).toBe("Red");
  });

  it("strips a leading 'Section' prefix and compound suffixes", () => {
    expect(normalizeSectionName("Section B")).toBe("B");
    expect(normalizeSectionName("section blue")).toBe("blue");
    expect(normalizeSectionName("Class 10 - Section A")).toBe("A");
  });

  it("returns empty string for missing input so callers can tell 'no data' apart from 'A'", () => {
    expect(normalizeSectionName("")).toBe("");
    expect(normalizeSectionName(null)).toBe("");
    expect(normalizeSectionName(undefined)).toBe("");
  });
});

describe("extractSectionsFromClasses (T8)", () => {
  const fourSectionRows = [
    { classGrade: "Class 1", sectionName: "A" },
    { classGrade: "Class 1", sectionName: "B" },
    { classGrade: "Class 1", sectionName: "C" },
    { classGrade: "Class 1", sectionName: "D" },
    { classGrade: "Class 2", sectionName: "A" },
    { classGrade: "Class 2", sectionName: "B" },
  ];

  it("a tenant with sections A,B,C,D shows four", () => {
    expect(extractSectionsFromClasses(fourSectionRows)).toEqual(["A", "B", "C", "D"]);
  });

  it("filters to the requested class", () => {
    expect(extractSectionsFromClasses(fourSectionRows, "Class 2")).toEqual(["A", "B"]);
    expect(extractSectionsFromClasses(fourSectionRows, "Class 1")).toEqual(["A", "B", "C", "D"]);
  });

  it("a tenant with Blue/Red sections shows those (not mangled single letters)", () => {
    const rows = [
      { classGrade: "Class 1", sectionName: "Blue" },
      { classGrade: "Class 1", sectionName: "Red" },
      { classGrade: "Class 2", sectionName: "Blue" },
    ];
    expect(extractSectionsFromClasses(rows)).toEqual(["Blue", "Red"]);
    expect(extractSectionsFromClasses(rows, "Class 1")).toEqual(["Blue", "Red"]);
  });

  it("dedupes and returns [] when there is no data", () => {
    expect(extractSectionsFromClasses([])).toEqual([]);
    expect(extractSectionsFromClasses(undefined)).toEqual([]);
    expect(
      extractSectionsFromClasses([
        { classGrade: "Class 1", sectionName: "A" },
        { classGrade: "Class 1", sectionName: "A" },
      ])
    ).toEqual(["A"]);
  });
});

describe("resolveSectionNames (T8)", () => {
  it("the published config wins over the sections collection rows", () => {
    // GET /classes reconciles the sections collection to the canonical
    // 10x3 A/B/C matrix, so class rows alone can carry fabricated names
    // that must never shadow the tenant's published config.
    expect(
      resolveSectionNames({
        classRows: [
          { classGrade: "Class 1", sectionName: "A" },
          { classGrade: "Class 1", sectionName: "B" },
          { classGrade: "Class 1", sectionName: "C" },
        ],
        configSectionNames: ["Blue", "Red"],
      })
    ).toEqual({ sections: ["Blue", "Red"], isDefault: false });
  });

  it("per-class sections from the published config win for that class", () => {
    expect(
      resolveSectionNames({
        classRows: [{ classGrade: "Class 1", sectionName: "A" }],
        configSectionNames: ["A", "B", "C"],
        configClasses: [
          { name: "Class 1", sections: ["Blue"] },
          { name: "Class 2", sections: ["Red"] },
        ],
        classGrade: "Class 1",
      })
    ).toEqual({ sections: ["Blue"], isDefault: false });
  });

  it("falls back to the sections collection rows when no config exists", () => {
    expect(
      resolveSectionNames({
        classRows: [
          { classGrade: "Class 1", sectionName: "A" },
          { classGrade: "Class 1", sectionName: "B" },
          { classGrade: "Class 1", sectionName: "C" },
          { classGrade: "Class 1", sectionName: "D" },
        ],
        configSectionNames: [],
      })
    ).toEqual({ sections: ["A", "B", "C", "D"], isDefault: false });
    expect(
      resolveSectionNames({
        classRows: [
          { classGrade: "Class 1", sectionName: "Blue" },
          { classGrade: "Class 1", sectionName: "Red" },
        ],
      })
    ).toEqual({ sections: ["Blue", "Red"], isDefault: false });
  });

  it("uses the neutral default ['A'] — flagged as a default — only when no data exists", () => {
    expect(resolveSectionNames({ classRows: [], configSectionNames: [] })).toEqual({
      sections: ["A"],
      isDefault: true,
    });
    expect(resolveSectionNames({})).toEqual({ sections: ["A"], isDefault: true });
    expect(DEFAULT_SECTIONS).toEqual(["A"]);
  });
});
