import * as fs from "fs";
import * as path from "path";
import { MarksRepository } from "@/repositories/marks.repository";

jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  return createFirestoreTestFactory();
});

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("audit29 round4 — skill delete actually removes the key", () => {
  it("replaceSkills uses update() (wholesale map replace), never merge set", async () => {
    const { mockDocRef } = require("@/lib/firebase-admin");
    jest.clearAllMocks();
    const repo = new MarksRepository();
    await repo.replaceSkills("m1", { Reading: 5 }, "admin-1");
    expect(mockDocRef.update).toHaveBeenCalledWith(
      expect.objectContaining({ skills: { Reading: 5 }, updatedBy: "admin-1" })
    );
    expect(mockDocRef.set).not.toHaveBeenCalled();
  });

  it("deleteSkill/saveSkills go through replaceSkills, not merge upsert", () => {
    const svc = read("services/marks.service.ts");
    expect(svc).toContain("this.repo.replaceSkills(doc.id, next, userId)");
    expect(svc).not.toContain("upsert(doc.id, { skills: next");
    expect(svc).not.toContain("upsert(existingMarks[0].id, { skills:");
  });
});

describe("audit29 round4 — subject delete uses ConfirmDeleteModal", () => {
  it("curriculum page has no native confirm and wires the modal", () => {
    const page = read("app/(protected)/settings/curriculum/page.tsx");
    expect(page).not.toContain("window.confirm(");
    expect(page).toContain("ConfirmDeleteModal");
    expect(page).toContain("setSubjectToDelete(s)");
    expect(page).toContain("handleDeleteSubject(subjectToDelete)");
  });
});

describe("audit29 round4 — AI hooks outlive the 15s client timeout", () => {
  it("every AI hook posts with a 60s timeout", () => {
    const hooks = read("hooks/useAI.ts");
    const posts = hooks.match(/apiClient\.post\("[^"]+"/g) || [];
    const timed = hooks.match(/apiClient\.post\("[^"]+", [^)]*\{ timeout: 60000 \}\)/g) || [];
    expect(posts.length).toBeGreaterThanOrEqual(5);
    expect(timed.length).toBe(posts.length);
  });

  it("chatbot route logs provider failures instead of swallowing them", () => {
    const route = read("app/api/v1/ai/chatbot/route.ts");
    expect(route).toContain("AI chatbot provider failed");
    expect(route).toContain('catch(() => "Your School")');
  });
});
