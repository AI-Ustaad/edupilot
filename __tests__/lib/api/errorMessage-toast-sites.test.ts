// __tests__/lib/api/errorMessage-toast-sites.test.ts
// B12 follow-up (28 Nov): the same unsafe error-toast vector that crashed
// the whole app in B12 round 1 — taking a toast message straight from
// err?.response?.data?.message, which Vercel platform errors can carry as
// an OBJECT — still existed in six more files. Every error toast / setError
// in these files must route through extractErrorMessage(), which always
// returns a string, so no error object can ever reach a toast or render as
// a React child again.
//
// This test pins the fix by source assertion (repo precedent:
// __tests__/ui/leave-requests-heading-b26.test.ts): it fails if any of the
// eight sites regresses to the raw pattern.
import { readFileSync } from "fs";
import { join } from "path";

const read = (rel: string) =>
  readFileSync(join(process.cwd(), rel), "utf8");

// file -> number of extractErrorMessage() call sites expected in it
const SITES: Array<{ file: string; calls: number }> = [
  // 2 since batch-2 Item A: useSetCurrentAcademicYear added a second
  // extractErrorMessage error toast in useAdmin.ts.
  { file: "hooks/useAdmin.ts", calls: 2 },
  { file: "hooks/useStaff.ts", calls: 3 },
  { file: "app/(protected)/fees/structure/page.tsx", calls: 1 },
  { file: "app/(protected)/settings/billing/page.tsx", calls: 1 },
  { file: "app/(protected)/students/add/page.tsx", calls: 1 },
  { file: "app/(protected)/students/ocr-admission/page.tsx", calls: 1 },
];

// The raw pattern that crashed B12: a response body field passed straight
// into a toast / setError with no string guarantee. (The students/add
// guarded read of errors[0].message is excluded: it is only used after a
// typeof === "string" check, so it can never carry an object.)
const RAW_TOAST_PATTERN =
  /err\?\.response\?\.data\?\.message|err\.response\?\.data\?\.message/;

describe("error-toast sites route through extractErrorMessage", () => {
  it.each(SITES)("routes every error toast in $file through extractErrorMessage", ({ file, calls }) => {
    const source = read(file);
    expect(source).toContain('from "@/lib/api/errorMessage"');
    // Call sites all pass the caught error first; the import and comments
    // do not match this shape.
    const callCount = (source.match(/extractErrorMessage\(err/g) || []).length;
    expect(callCount).toBe(calls);
    expect(source).not.toMatch(RAW_TOAST_PATTERN);
  });

  it("keeps the students/add first-validation-error read string-guarded", () => {
    const source = read("app/(protected)/students/add/page.tsx");
    expect(source).toContain('typeof firstValidationError === "string"');
  });
});
