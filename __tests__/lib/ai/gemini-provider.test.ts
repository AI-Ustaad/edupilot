import { GeminiProvider, GEMINI_DEFAULT_MODEL, isGemini3OrLater, resolveGeminiModel } from "@/lib/ai/providers/GeminiProvider";
import { ExamService } from "@/services/ai/exam.service";
import { TimetableService } from "@/services/ai/timetable.service";

describe("GeminiProvider Response Mode and Temperature Config", () => {
  const originalFetch = global.fetch;
  const originalGeminiModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-api-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalGeminiModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalGeminiModel;
  });

  it("defaults to natural language mode without responseMimeType when no option is provided", async () => {
    let capturedBody: any = null;
    let capturedUrl = "";

    global.fetch = jest.fn().mockImplementation(async (url: string, init: any) => {
      capturedUrl = url;
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Natural language response" }] } }],
            usageMetadata: { totalTokenCount: 20 },
          }),
      };
    }) as any;

    const provider = new GeminiProvider();
    const res = await provider.generateContent("Hello, write an essay");

    expect(res.text).toBe("Natural language response");
    expect(capturedBody).toBeDefined();
    // Default model is the current GA Flash model — the retired 1.5-flash
    // broke both OCR endpoints (5 Dec live check: model not found on v1beta).
    expect(capturedUrl).toContain("models/gemini-3.8-flash:generateContent");
    // CRITICAL: responseMimeType MUST NOT be application/json by default
    expect(capturedBody.generationConfig.responseMimeType).toBeUndefined();
    // Gemini 3+ models reject the sampling parameters — temperature is omitted.
    expect(capturedBody.generationConfig.temperature).toBeUndefined();
  });

  it("passes responseMimeType application/json when explicitly requested by structured callers", async () => {
    let capturedBody: any = null;

    global.fetch = jest.fn().mockImplementation(async (url: string, init: any) => {
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "{\"result\": true}" }] } }],
            usageMetadata: { totalTokenCount: 15 },
          }),
      };
    }) as any;

    const provider = new GeminiProvider();
    const res = await provider.generateContent(
      "Extract JSON",
      undefined,
      undefined,
      { responseMimeType: "application/json", temperature: 0.2 }
    );

    expect(res.text).toBe("{\"result\": true}");
    expect(capturedBody).toBeDefined();
    expect(capturedBody.generationConfig.responseMimeType).toBe("application/json");
    // An explicitly passed temperature is dropped for Gemini 3+ models
    // (migration rule: sampling parameters are removed for Gemini 3+).
    expect(capturedBody.generationConfig.temperature).toBeUndefined();
  });

  it("ExamService invokes provider with application/json mode", async () => {
    const mockProvider = {
      name: "gemini",
      getConfig: () => ({ model: "gemini-3.8-flash" }),
      isAvailable: () => true,
      generateContent: jest.fn().mockResolvedValue({
        text: JSON.stringify({
          mcqs: [{ question: "Q1", options: ["A", "B"], correct: "A" }],
          shortAnswers: [],
          longAnswer: { question: "Q2", modelAnswer: "Ans" },
        }),
        tokensUsed: 50,
      }),
    } as any;

    const examService = new ExamService(mockProvider);
    await examService.generateExam({
      className: "Grade 10",
      subject: "Science",
      topic: "Physics",
      difficulty: "medium",
    });

    expect(mockProvider.generateContent).toHaveBeenCalledWith(
      expect.any(String),
      undefined,
      undefined,
      { responseMimeType: "application/json" }
    );
  });
});

describe("GeminiProvider model selection (retired-model guard)", () => {
  const originalGeminiModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-api-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    if (originalGeminiModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalGeminiModel;
  });

  it("defaults to the current GA Flash model when GEMINI_MODEL is unset", () => {
    delete process.env.GEMINI_MODEL;
    expect(GEMINI_DEFAULT_MODEL).toBe("gemini-3.8-flash");
    expect(new GeminiProvider().getConfig().model).toBe("gemini-3.8-flash");
  });

  it.each(["gemini-1.5-flash", "gemini-1.5-flash-001", "gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"])(
    "falls back to the default for retired model %s (never the retired name)",
    (retired) => {
      expect(resolveGeminiModel(retired)).toBe("gemini-3.8-flash");
      process.env.GEMINI_MODEL = retired;
      expect(new GeminiProvider().getConfig().model).toBe("gemini-3.8-flash");
    }
  );

  it.each(["gemini-3.8-flash", "gemini-3.5-flash-lite"])(
    "honours a current model %s from GEMINI_MODEL",
    (current) => {
      expect(resolveGeminiModel(current)).toBe(current);
      process.env.GEMINI_MODEL = current;
      expect(new GeminiProvider().getConfig().model).toBe(current);
    }
  );

  it("isGemini3OrLater detects the Gemini 3+ boundary", () => {
    expect(isGemini3OrLater("gemini-3.8-flash")).toBe(true);
    expect(isGemini3OrLater("gemini-3.5-flash-lite")).toBe(true);
    expect(isGemini3OrLater("gemini-2.5-flash")).toBe(false);
    expect(isGemini3OrLater("gemini-1.5-flash")).toBe(false);
  });
});

describe("GeminiProvider thinking level (Gemini 3+ latency, rows 20 + 59)", () => {
  const originalFetch = global.fetch;
  const originalGeminiModel = process.env.GEMINI_MODEL;

  const mockOkFetch = () => {
    let capturedBody: any = null;
    global.fetch = jest.fn().mockImplementation(async (_url: string, init: any) => {
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "ok" }] } }],
            usageMetadata: { totalTokenCount: 10 },
          }),
      };
    }) as any;
    return () => capturedBody;
  };

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalGeminiModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalGeminiModel;
  });

  it("sends thinkingLevel low for Gemini 3+ models so long generations stay inside the client timeout", async () => {
    const getBody = mockOkFetch();
    await new GeminiProvider().generateContent("Hello");
    expect(getBody().generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    // Temperature must still be omitted for Gemini 3+ models.
    expect(getBody().generationConfig.temperature).toBeUndefined();
  });

  it("sends no thinkingConfig for pre-3 models (temperature instead)", async () => {
    const getBody = mockOkFetch();
    process.env.GEMINI_MODEL = "gemini-2.0-pro";
    await new GeminiProvider().generateContent("Hello");
    expect(getBody().generationConfig.thinkingConfig).toBeUndefined();
    expect(getBody().generationConfig.temperature).toBe(0.1);
  });
});
