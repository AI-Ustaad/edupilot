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

describe("GeminiProvider per-call attempt budget (OCR timeout, 6 Dec)", () => {
  const originalFetch = global.fetch;

  // A fetch that hangs until its AbortSignal fires, then rejects AbortError —
  // the way a stalled provider call behaves under load.
  const hangingFetch = () =>
    jest.fn().mockImplementation((_url: string, init: any) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const err: any = new Error("The operation was aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as any;

  // A fetch that fails fast (network error, no HTTP status).
  const failingFetch = () =>
    jest.fn().mockRejectedValue(new Error("network down")) as any;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it("one 45 s-style attempt: a hanging call aborts once and is NOT retried", async () => {
    global.fetch = hangingFetch();
    const started = Date.now();
    await expect(
      new GeminiProvider().generateContent("Extract", undefined, undefined, {
        timeoutMs: 50,
        maxRetries: 1,
      })
    ).rejects.toThrow("AI request timed out");
    // Single attempt only — no retry after the abort.
    expect(global.fetch).toHaveBeenCalledTimes(1);
    // The 50 ms override (not the 25 s default) governed the attempt.
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a slow-but-successful call inside a long window returns instead of timing out", async () => {
    global.fetch = jest.fn().mockImplementation(async (_url: string, _init: any) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "{\"ok\": true}" }] } }],
            usageMetadata: { totalTokenCount: 10 },
          }),
      };
    }) as any;
    const res = await new GeminiProvider().generateContent("Extract", undefined, undefined, {
      timeoutMs: 1000,
      maxRetries: 1,
    });
    expect(res.text).toBe("{\"ok\": true}");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("default behaviour still retries a fast failure twice", async () => {
    global.fetch = failingFetch();
    await expect(new GeminiProvider().generateContent("Hello")).rejects.toThrow("network down");
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("maxRetries: 1 override stops after one fast failure", async () => {
    global.fetch = failingFetch();
    await expect(
      new GeminiProvider().generateContent("Hello", undefined, undefined, { maxRetries: 1 })
    ).rejects.toThrow("network down");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("invalid overrides fall back to the provider defaults", async () => {
    global.fetch = failingFetch();
    await expect(
      new GeminiProvider().generateContent("Hello", undefined, undefined, {
        timeoutMs: -5,
        maxRetries: 0,
      })
    ).rejects.toThrow("network down");
    // Default maxRetries (2) applied, not the invalid 0.
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("GeminiProvider per-call model override (OCR lite model, 6 Dec)", () => {
  const originalFetch = global.fetch;

  const mockOkFetch = () => {
    let capturedUrl = "";
    let capturedBody: any = null;
    global.fetch = jest.fn().mockImplementation(async (url: string, init: any) => {
      capturedUrl = url;
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "{\"ok\": true}" }] } }],
            usageMetadata: { totalTokenCount: 10 },
          }),
      };
    }) as any;
    return { getUrl: () => capturedUrl, getBody: () => capturedBody };
  };

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it("a model override calls that model and reports it as modelUsed", async () => {
    const { getUrl, getBody } = mockOkFetch();
    const res = await new GeminiProvider().generateContent("Extract", undefined, undefined, {
      model: "gemini-3.5-flash-lite",
    });
    expect(getUrl()).toContain("models/gemini-3.5-flash-lite:generateContent");
    expect(res.modelUsed).toBe("gemini-3.5-flash-lite");
    // The lite model is Gemini 3.x too: thinkingLevel low, no temperature.
    expect(getBody().generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(getBody().generationConfig.temperature).toBeUndefined();
  });

  it("no override keeps the configured default model", async () => {
    const { getUrl } = mockOkFetch();
    const res = await new GeminiProvider().generateContent("Hello");
    expect(getUrl()).toContain("models/gemini-3.8-flash:generateContent");
    expect(res.modelUsed).toBe("gemini-3.8-flash");
  });

  it("a retired model override falls back to the configured default", async () => {
    const { getUrl } = mockOkFetch();
    const res = await new GeminiProvider().generateContent("Hello", undefined, undefined, {
      model: "gemini-2.5-flash",
    });
    expect(getUrl()).toContain("models/gemini-3.8-flash:generateContent");
    expect(res.modelUsed).toBe("gemini-3.8-flash");
  });

  it("an empty model override keeps the configured default", async () => {
    const { getUrl } = mockOkFetch();
    const res = await new GeminiProvider().generateContent("Hello", undefined, undefined, {
      model: "  ",
    });
    expect(getUrl()).toContain("models/gemini-3.8-flash:generateContent");
    expect(res.modelUsed).toBe("gemini-3.8-flash");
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
