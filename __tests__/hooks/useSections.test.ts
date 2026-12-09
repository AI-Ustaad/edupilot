/**
 * @jest-environment jsdom
 */
/**
 * __tests__/hooks/useSections.test.ts
 *
 * T8: useSections(classGrade?) returns the tenant's real sections — from the
 * sections collection (useClasses) first, then the published configuration
 * (useSettings -> academic.sectionNames) — and the neutral default ["A"]
 * with isDefault: true only when no data exists.
 */
import { renderHook } from "@testing-library/react";
import { useSections } from "@/hooks/useSections";
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";

jest.mock("@/hooks/useClasses", () => ({ useClasses: jest.fn() }));
jest.mock("@/hooks/useSettings", () => ({ useSettings: jest.fn() }));

const mockUseClasses = useClasses as jest.Mock;
const mockUseSettings = useSettings as jest.Mock;

function setup(args: {
  classRows?: Array<Record<string, string>>;
  configSectionNames?: string[];
  classesLoading?: boolean;
  settingsLoading?: boolean;
}) {
  mockUseClasses.mockReturnValue({
    data: args.classRows ?? [],
    isLoading: args.classesLoading ?? false,
  });
  mockUseSettings.mockReturnValue({
    data:
      args.configSectionNames === undefined
        ? undefined
        : { sectionNames: args.configSectionNames },
    isLoading: args.settingsLoading ?? false,
  });
}

describe("useSections (T8)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("a tenant with sections A,B,C,D shows four (timetable / promote / add-student source)", () => {
    setup({
      classRows: [
        { classGrade: "Class 1", sectionName: "A" },
        { classGrade: "Class 1", sectionName: "B" },
        { classGrade: "Class 1", sectionName: "C" },
        { classGrade: "Class 1", sectionName: "D" },
      ],
      configSectionNames: ["A", "B", "C", "D"],
    });
    const { result } = renderHook(() => useSections());
    expect(result.current.sections).toEqual(["A", "B", "C", "D"]);
    expect(result.current.isDefault).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });

  it("a tenant with Blue/Red sections shows those", () => {
    setup({
      classRows: [
        { classGrade: "Class 1", sectionName: "Blue" },
        { classGrade: "Class 2", sectionName: "Red" },
      ],
      configSectionNames: ["Blue", "Red"],
    });
    const { result } = renderHook(() => useSections());
    expect(result.current.sections).toEqual(["Blue", "Red"]);
    expect(result.current.isDefault).toBe(false);
  });

  it("the published config wins over fabricated A/B/C class rows", () => {
    // GET /classes reconciles the sections collection to the canonical
    // 10x3 matrix, so the rows can be A/B/C even for a Blue/Red tenant.
    setup({
      classRows: [
        { classGrade: "Class 1", sectionName: "A" },
        { classGrade: "Class 1", sectionName: "B" },
        { classGrade: "Class 1", sectionName: "C" },
      ],
      configSectionNames: ["Blue", "Red"],
    });
    const { result } = renderHook(() => useSections());
    expect(result.current.sections).toEqual(["Blue", "Red"]);
    expect(result.current.isDefault).toBe(false);
  });

  it("filters to the requested class when one is given", () => {
    setup({
      classRows: [
        { classGrade: "Class 1", sectionName: "A" },
        { classGrade: "Class 1", sectionName: "B" },
        { classGrade: "Class 2", sectionName: "C" },
        { classGrade: "Class 2", sectionName: "D" },
      ],
    });
    const { result } = renderHook(() => useSections("Class 2"));
    expect(result.current.sections).toEqual(["C", "D"]);
  });

  it("falls back to the published config sectionNames when no class rows exist", () => {
    setup({ classRows: [], configSectionNames: ["Blue", "Red"] });
    const { result } = renderHook(() => useSections());
    expect(result.current.sections).toEqual(["Blue", "Red"]);
    expect(result.current.isDefault).toBe(false);
  });

  it("returns the neutral default ['A'] with isDefault: true only when no data exists", () => {
    setup({ classRows: [], configSectionNames: [] });
    const { result } = renderHook(() => useSections());
    expect(result.current.sections).toEqual(["A"]);
    expect(result.current.isDefault).toBe(true);
  });

  it("reports loading while either source is loading", () => {
    setup({ classRows: [], configSectionNames: [], classesLoading: true });
    const { result } = renderHook(() => useSections());
    expect(result.current.isLoading).toBe(true);
  });
});
