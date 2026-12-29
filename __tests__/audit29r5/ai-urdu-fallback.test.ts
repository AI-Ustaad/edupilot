import * as fs from "fs";
import * as path from "path";
import { TeacherAgent } from "@/lib/ai/strategies/TeacherAgent";
import { GeminiProvider, GEMINI_LITE_MODEL } from "@/lib/ai/providers/GeminiProvider";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("audit29 round5 — AI Urdu answers, no masked fallback", () => {
  it("TeacherAgent prompt forces same language/script and direct answers", () => {
    const agent = new TeacherAgent();
    const sys = agent.buildSystemPrompt({ tenantId: "t1", userId: "u1", userRole: "admin", query: "x" } as any);
    expect(sys).toContain("SAME language and script");
    expect(sys).toContain("Urdu script question -> Urdu script answer");
    expect(sys).toContain("general-knowledge");
    const user = agent.buildUserPrompt({ tenantId: "t1", userId: "u1", userRole: "admin", query: "پاکستان کا دارالحکومت کیا ہے؟" } as any);
    expect(user).toContain("پاکستان کا دارالحکومت کیا ہے؟");
    expect(user).not.toContain("Suggested approaches or resources");
  });

  it("chatbot + agents use lite model, one 45s attempt, labelled fallback, failure telemetry", () => {
    for (const route of ["app/api/v1/ai/chatbot/route.ts", "app/api/v1/ai/agents/route.ts"]) {
      const src = read(route);
      expect(src).toContain("GEMINI_LITE_MODEL");
      expect(src).toContain("timeoutMs: 45000");
      expect(src).toContain("maxRetries: 1");
      expect(src).toContain("fallback: true");
      expect(src).toContain("fallback: false");
      expect(src).toContain("success: false");
      expect(src).toContain("AI provider could not answer");
    }
    const chatbot = read("app/api/v1/ai/chatbot/route.ts");
    expect(chatbot).toContain("AI provider اس وقت جواب نہیں دے سکا");
    expect(chatbot).toContain("isUrduScript");
    // agents route previously had NO provider error log at all
    expect(read("app/api/v1/ai/agents/route.ts")).toContain("AI agent provider failed");
  });

  it("provider rejects empty text instead of returning a blank answer", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "  " }] } }] }),
    }) as any;
    try {
      await expect(new GeminiProvider().generateContent("hello", undefined, undefined, { model: GEMINI_LITE_MODEL }))
        .rejects.toThrow(/empty response/);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
