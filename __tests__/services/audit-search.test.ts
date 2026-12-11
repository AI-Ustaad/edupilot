// Audit Center search — 10 Dec 2026 re-audit #46.
//
// The old search filtered the latest 100 records in the browser, so it
// could never return a match older than the 100-window ("behavior" → 5,
// not the 8 that exist). The search now runs server-side over a wider
// window; this pins the matcher semantics: case-insensitive substring
// over action / user / email / entity / metadata.

import { matchesAuditSearch } from "@/services/AuditService";

const behaviorLog = (overrides: any = {}) => ({
  id: "log-1",
  action: "behavior.recorded",
  userId: "admin-1",
  userName: "Sindhu",
  userEmail: "sindhu.sgd143@gmail.com",
  entityType: "behavior",
  entityId: "stu-1",
  metadata: { studentId: "stu-1", points: 5 },
  createdAt: "2026-12-10T10:00:00.000Z",
  ...overrides,
});

describe("matchesAuditSearch — 10 Dec 2026 re-audit #46", () => {
  test("empty term matches everything", () => {
    expect(matchesAuditSearch(behaviorLog(), "")).toBe(true);
    expect(matchesAuditSearch(behaviorLog(), "   ")).toBe(true);
  });

  test("matches the action prefix (behavior.*)", () => {
    expect(matchesAuditSearch(behaviorLog(), "behavior")).toBe(true);
    expect(matchesAuditSearch(behaviorLog(), "BEHAVIOR")).toBe(true);
    expect(matchesAuditSearch(behaviorLog(), "behavior.recorded")).toBe(true);
    expect(matchesAuditSearch(behaviorLog(), "behavior.deleted")).toBe(false);
  });

  test("matches entity type and entity id", () => {
    expect(matchesAuditSearch(behaviorLog(), "stu-1")).toBe(true);
  });

  test("matches the resolved user name and email", () => {
    expect(matchesAuditSearch(behaviorLog(), "sindhu")).toBe(true);
    expect(matchesAuditSearch(behaviorLog(), "sgd143@gmail.com")).toBe(true);
  });

  test("matches a value that lives ONLY in metadata", () => {
    // The old client filter never looked at metadata, so a record whose
    // only match is a metadata note was invisible to search.
    const log = behaviorLog({
      action: "points.recorded",
      entityType: "student",
      metadata: { note: "behavior referral — talking in class", points: -5 },
    });
    expect(matchesAuditSearch(log, "behavior referral")).toBe(true);
    expect(matchesAuditSearch(log, "talking in class")).toBe(true);
  });

  test("does not match unrelated terms", () => {
    expect(matchesAuditSearch(behaviorLog(), "attendance")).toBe(false);
    expect(matchesAuditSearch(behaviorLog(), "fee")).toBe(false);
  });

  test("never throws on missing or unserializable fields", () => {
    expect(matchesAuditSearch({}, "behavior")).toBe(false);
    expect(matchesAuditSearch(null, "behavior")).toBe(false);
    const circular: any = { action: "mark.saved" };
    circular.metadata = { self: circular };
    expect(matchesAuditSearch(circular, "mark.saved")).toBe(true);
  });
});
