import { sortCommentsNewestFirst, latestComment } from "@/lib/report-comments/comments";
import type { StudentComment } from "@/entities/student.entity";

function comment(overrides: Partial<StudentComment> & { id: string }): StudentComment {
  return {
    comment: "remark",
    commentedBy: "teacher-1",
    commentedAt: "2026-11-26T10:00:00.000Z",
    type: "comment",
    ...overrides,
  };
}

describe("sortCommentsNewestFirst / latestComment (N19)", () => {
  it("orders comments newest first", () => {
    const older = comment({ id: "a", commentedAt: "2026-11-20T10:00:00.000Z" });
    const newer = comment({ id: "b", commentedAt: "2026-11-26T10:00:00.000Z" });
    const newest = comment({ id: "c", commentedAt: "2026-11-28T09:00:00.000Z" });
    expect(sortCommentsNewestFirst([older, newest, newer]).map((c) => c.id)).toEqual(["c", "b", "a"]);
  });

  it("latestComment returns the single most recent comment", () => {
    const older = comment({ id: "a", commentedAt: "2026-11-20T10:00:00.000Z" });
    const newer = comment({ id: "b", commentedAt: "2026-11-26T10:00:00.000Z" });
    expect(latestComment([older, newer])?.id).toBe("b");
    expect(latestComment([])).toBeUndefined();
    expect(latestComment(undefined)).toBeUndefined();
    expect(latestComment(null)).toBeUndefined();
  });

  it("returns [] for undefined / null / empty input", () => {
    expect(sortCommentsNewestFirst(undefined)).toEqual([]);
    expect(sortCommentsNewestFirst(null)).toEqual([]);
    expect(sortCommentsNewestFirst([])).toEqual([]);
  });

  it("sorts comments with a missing or unparseable date last, never throws", () => {
    const dated = comment({ id: "a", commentedAt: "2026-11-26T10:00:00.000Z" });
    const dateless = comment({ id: "b", commentedAt: "" });
    const garbage = comment({ id: "c", commentedAt: "not-a-date" });
    expect(sortCommentsNewestFirst([dateless, garbage, dated]).map((c) => c.id)[0]).toBe("a");
  });

  it("does not mutate the input array", () => {
    const older = comment({ id: "a", commentedAt: "2026-11-20T10:00:00.000Z" });
    const newer = comment({ id: "b", commentedAt: "2026-11-26T10:00:00.000Z" });
    const input = [older, newer];
    sortCommentsNewestFirst(input);
    expect(input.map((c) => c.id)).toEqual(["a", "b"]);
  });
});
