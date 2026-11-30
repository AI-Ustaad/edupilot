// __tests__/video-lectures/teacher-video-library-filters.test.ts
// Video Library filters on the TEACHER page (29 Nov, B12 follow-ups
// acceptance failure): PR #45 made the GET /api/v1/video-lectures route
// read classGrade/subject and the service filter in JS, and the student
// Video Library page (app/(protected)/video-lectures) already wires those
// params through useVideos(filterClass, filterSubject) — but the teacher
// page (app/(protected)/teacher/video-lectures) called useVideos() with no
// arguments and had NO list-filter controls at all. The only Class/Subject
// dropdowns on that page belonged to the upload form, so the Uploaded
// Videos list could never be narrowed. Live verification 29 Nov 00:03–
// 00:12 PKT confirmed it: selecting Class 1 / Mathematics changed only
// the upload form; the list stayed "No videos uploaded yet."
//
// These source assertions pin the fix: the teacher page must hold filter
// state, pass it to useVideos, and render Class + Subject list-filter
// controls (with a clear action) in the Uploaded Videos section — while
// the upload form stays untouched.

import * as fs from "fs";
import * as path from "path";

const root = path.join(__dirname, "..", "..");
const teacherPage = fs.readFileSync(
  path.join(root, "app/(protected)/teacher/video-lectures/page.tsx"),
  "utf8"
);

describe("Teacher Video Library: Uploaded Videos list has Class + Subject filters", () => {
  it("passes the filter state to useVideos (not a bare useVideos() call)", () => {
    expect(teacherPage).toContain("useVideos(filterClass, filterSubject)");
    expect(teacherPage).not.toMatch(/useVideos\(\s*\)/);
  });

  it("holds Class and Subject filter state", () => {
    expect(teacherPage).toContain('const [filterClass, setFilterClass] = useState("")');
    expect(teacherPage).toContain('const [filterSubject, setFilterSubject] = useState("")');
  });

  it("renders Class and Subject filter selects with All options", () => {
    expect(teacherPage).toContain("All Classes");
    expect(teacherPage).toContain("All Subjects");
    expect(teacherPage).toContain('aria-label="Filter by class"');
    expect(teacherPage).toContain('aria-label="Filter by subject"');
  });

  it("renders the filter controls in the Uploaded Videos section, not the upload form", () => {
    // The controls must sit after the list heading in the source, so they
    // filter the list — the upload form lives above the heading.
    const headingAt = teacherPage.indexOf("Uploaded Videos");
    const classOptionAt = teacherPage.indexOf("All Classes");
    expect(headingAt).toBeGreaterThan(-1);
    expect(classOptionAt).toBeGreaterThan(headingAt);
  });

  it("changing the class filter resets the subject (a stale subject would filter everything out)", () => {
    expect(teacherPage).toContain('setFilterClass(e.target.value)');
    expect(teacherPage).toContain('setFilterSubject("")');
  });

  it("offers a Clear Filters action that resets both filters", () => {
    expect(teacherPage).toContain("Clear Filters");
  });

  it("draws class options from useClasses/extractUniqueClasses and subjects from settings, like the student library page", () => {
    expect(teacherPage).toContain("useClasses");
    expect(teacherPage).toContain("extractUniqueClasses");
    expect(teacherPage).toContain("useSettings");
    expect(teacherPage).toContain("settings?.subjects");
  });

  it("leaves the upload form untouched (still rendered, no list-filter wiring inside it)", () => {
    expect(teacherPage).toContain("<VideoUploadForm />");
  });
});
