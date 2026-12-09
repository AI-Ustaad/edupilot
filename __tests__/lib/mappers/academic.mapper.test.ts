/**
 * __tests__/lib/mappers/academic.mapper.test.ts
 *
 * T8: mapAcademic must map the tenant's real sections — the published
 * config's academic.sectionNames and real per-class sections — instead of
 * fixing ["A","B","C"]. Only when a tenant has no section data at all does
 * the neutral default ["A"] apply.
 */
import { mapAcademic } from "@/lib/mappers/academic.mapper";

function configWith(overrides: Record<string, unknown>) {
  return {
    academic: {
      levels: ["Primary", "Middle", "Secondary"],
      classes: Array.from({ length: 10 }, (_, i) => ({
        id: `cls_${i + 1}`,
        name: `Class ${i + 1}`,
      })),
      sectionNames: ["A", "B", "C"],
      subjects: ["English", "Mathematics"],
      ...(overrides as Record<string, unknown>),
    },
  } as never;
}

describe("mapAcademic (T8)", () => {
  it("a tenant with sections A,B,C,D shows four", () => {
    const vm = mapAcademic(configWith({ sectionNames: ["A", "B", "C", "D"] }));
    expect(vm.sectionNames).toEqual(["A", "B", "C", "D"]);
    expect(vm.sectionCount).toBe(4);
    expect(vm.classes).toHaveLength(10);
    expect(vm.classes[0].sections).toEqual(["A", "B", "C", "D"]);
    expect(vm.classes[9].sections).toEqual(["A", "B", "C", "D"]);
  });

  it("a tenant with Blue/Red sections shows those", () => {
    const vm = mapAcademic(configWith({ sectionNames: ["Blue", "Red"] }));
    expect(vm.sectionNames).toEqual(["Blue", "Red"]);
    expect(vm.sectionCount).toBe(2);
    expect(vm.classes[0].sections).toEqual(["Blue", "Red"]);
  });

  it("maps real per-class sections instead of the tenant-wide list", () => {
    const vm = mapAcademic(
      configWith({
        sectionNames: ["A", "B", "C"],
        classes: [
          { id: "cls_1", name: "Class 1", sections: ["Blue"] },
          { id: "cls_2", name: "Class 2", sections: ["Red", "Blue"] },
          { id: "cls_3", name: "Class 3" },
        ],
      })
    );
    expect(vm.classes[0].sections).toEqual(["Blue"]);
    expect(vm.classes[1].sections).toEqual(["Blue", "Red"]); // sorted
    // A class with no per-class sections falls back to the tenant list.
    expect(vm.classes[2].sections).toEqual(["A", "B", "C"]);
  });

  it("unions per-class sections when the tenant has no sectionNames list", () => {
    const vm = mapAcademic(
      configWith({
        sectionNames: [],
        classes: [
          { id: "cls_1", name: "Class 1", sections: ["Blue"] },
          { id: "cls_2", name: "Class 2", sections: ["Red"] },
        ],
      })
    );
    expect(vm.sectionNames).toEqual(["Blue", "Red"]);
    expect(vm.sectionCount).toBe(2);
  });

  it("uses the neutral default ['A'] only when no section data exists at all", () => {
    const vm = mapAcademic(
      configWith({ sectionNames: [], classes: [{ id: "cls_1", name: "Class 1" }] })
    );
    expect(vm.sectionNames).toEqual(["A"]);
    expect(vm.sectionCount).toBe(1);
    expect(vm.classes[0].sections).toEqual(["A"]);
  });
});
