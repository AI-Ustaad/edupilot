// lib/ai/providers/GeminiProvider.ts
import { AIProvider, AIProviderResponse, GenerateContentOptions } from "@/interfaces/IAIGateway";
import { AIProviderConfig } from "@/types/ocr";
import { ProviderException } from "@/errors/AppError";
import { logger } from "@/lib/logger/logger";

// Current default model (Dec 2026). gemini-1.5-flash, gemini-2.0-flash and
// gemini-2.5-flash are all retired — the Gemini API answers
// "models/<name> is not found for API version v1beta" for them, which broke
// both OCR endpoints (5 Dec live check). gemini-3.8-flash is the current GA
// Flash model on v1beta (Vertex lifecycle: retirement Sep 2027 or later).
export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";

// Latency-sensitive lite tier (Stable/GA, same key/API). Interactive chat
// uses this: the 3.8-flash default timed out at 25 s x 2 attempts on the
// live chatbot (29 Dec 21:31 PKT log: "AI request timed out after
// retries"), and the route masked it with a generic English briefing.
export const GEMINI_LITE_MODEL = "gemini-3.5-flash-lite";

// Model names Google has retired (Vertex AI lifecycle + Gemini API). Any of
// these configured via GEMINI_MODEL (or left over from an old default) falls
// back to GEMINI_DEFAULT_MODEL instead of failing at request time.
const RETIRED_GEMINI_MODELS = new Set([
  "gemini-1.0-pro",
  "gemini-1.0-pro-001",
  "gemini-1.0-pro-002",
  "gemini-1.0-pro-vision-001",
  "gemini-1.5-flash",
  "gemini-1.5-flash-001",
  "gemini-1.5-flash-002",
  "gemini-1.5-pro",
  "gemini-1.5-pro-001",
  "gemini-1.5-pro-002",
  "gemini-2.0-flash",
  "gemini-2.0-flash-001",
  "gemini-2.0-flash-lite",
  "gemini-2.0-flash-lite-001",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
]);

// Gemini 3 and later drop the sampling parameters (temperature / top_p /
// top_k) — the migration guide requires removing them, so they must not be
// sent for these models.
export function isGemini3OrLater(model: string): boolean {
  const match = /^gemini-(\d+)\b/.exec(model.trim());
  return match !== null && Number(match[1]) >= 3;
}

// Resolve the configured model: empty or retired names fall back to the
// current default; any other (current) name is honoured as-is so
// GEMINI_MODEL keeps working as an override.
export function resolveGeminiModel(rawModel?: string): string {
  const candidate = (rawModel ?? "").trim();
  if (!candidate || RETIRED_GEMINI_MODELS.has(candidate)) {
    return GEMINI_DEFAULT_MODEL;
  }
  return candidate;
}

export class GeminiProvider implements AIProvider {
  public readonly name = "gemini";

  private readonly config: AIProviderConfig;

  constructor() {
    const model = resolveGeminiModel(process.env.GEMINI_MODEL);
    const baseUrl = (process.env.GEMINI_BASE ?? "https://generativelanguage.googleapis.com/v1beta").trim();
    const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";

    this.config = {
      name: "gemini",
      model,
      apiKey,
      baseUrl,
      timeout: 25000,
      maxRetries: 2,
    };
  }

  getConfig(): AIProviderConfig {
    return this.config;
  }

  isAvailable(): boolean {
    return !!this.config.apiKey;
  }

  async generateContent(
    prompt: string,
    systemInstruction?: string,
    file?: { data: string; mimeType: string },
    options?: GenerateContentOptions
  ): Promise<AIProviderResponse> {
    if (!this.isAvailable()) {
      throw new ProviderException("GEMINI_API_KEY is not configured");
    }

    // Per-call model override (OCR passes the lite model). Empty or retired
    // names fall back to the configured default via resolveGeminiModel, so
    // a bad override can never point a call at a retired model; every other
    // caller omits it and keeps the default.
    const model =
      typeof options?.model === "string" && options.model.trim()
        ? resolveGeminiModel(options.model)
        : this.config.model;

    const url = `${this.config.baseUrl}/models/${model}:generateContent`;

    const parts: any[] = [];

    if (file) {
      parts.push({
        inline_data: {
          mime_type: file.mimeType,
          data: file.data,
        },
      });
    }

    parts.push({ text: prompt });

    // Gemini 3+ models reject the sampling parameters — only send temperature
    // for older models. responseMimeType / maxOutputTokens stay supported.
    // The check runs on the effective (possibly overridden) model: the lite
    // model is a Gemini 3.x model too, so it gets thinkingLevel low and no
    // temperature, exactly like the default.
    const generationConfig: Record<string, any> = {};
    if (!isGemini3OrLater(model)) {
      generationConfig.temperature = typeof options?.temperature === "number" ? options.temperature : 0.1;
    } else {
      // Gemini 3.x thinks by default (medium level) — the extra reasoning
      // pushed long generations past the 15 s client timeout (rows 20 + 59,
      // 6 Dec live check). "low" keeps real AI generation while staying fast.
      generationConfig.thinkingConfig = { thinkingLevel: "low" };
    }

    if (options?.responseMimeType) {
      generationConfig.responseMimeType = options.responseMimeType;
    }

    if ((options as any)?.maxOutputTokens) {
      generationConfig.maxOutputTokens = (options as any).maxOutputTokens;
    }

    const requestBody: any = {
      contents: [{ role: "user", parts }],
      generationConfig,
    };

    if (systemInstruction) {
      requestBody.system_instruction = { parts: [{ text: systemInstruction }] };
    }

    let lastError: any = null;

    // Per-call attempt budget. Callers may override the provider defaults
    // (25 s x 2 attempts) — the OCR path passes one 45 s attempt, because
    // two aborted 25 s attempts burn the whole 55 s client window under
    // provider load. Invalid values fall back to the configured defaults;
    // every other caller omits the options and is unaffected.
    const timeoutMs =
      typeof options?.timeoutMs === "number" &&
      Number.isFinite(options.timeoutMs) &&
      options.timeoutMs > 0
        ? Math.floor(options.timeoutMs)
        : this.config.timeout;
    const maxRetries =
      typeof options?.maxRetries === "number" &&
      Number.isInteger(options.maxRetries) &&
      options.maxRetries >= 1
        ? options.maxRetries
        : this.config.maxRetries;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.config.apiKey,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        const responseText = await res.text();

        if (!res.ok) {
          logger.warn(`[GeminiProvider] API error (attempt ${attempt + 1}):`, { metadata: { model, status: res.status, response: responseText.slice(0, 500) } });
          const isRetryable = /429|500|502|503|504/.test(String(res.status));
          if (isRetryable && attempt < maxRetries - 1) {
            await this.delay(1000 * (attempt + 1));
            continue;
          }
          let message = "AI provider error";
          try {
            const parsed = JSON.parse(responseText);
            if (parsed.error?.message) message = parsed.error.message;
          } catch {}
          throw new ProviderException(message, { status: res.status });
        }

        const data = JSON.parse(responseText);

        // Check safety blocks
        if (data.promptFeedback?.blockReason) {
          throw new ProviderException(`Content blocked by safety filter: ${data.promptFeedback.blockReason}`);
        }

        if (!data.candidates?.length) {
          throw new ProviderException("AI returned no candidates");
        }

        const candidate = data.candidates[0];

        if (candidate.finishReason && candidate.finishReason !== "STOP") {
          if (candidate.finishReason === "SAFETY" || candidate.finishReason === "RECITATION") {
            throw new ProviderException(`Content blocked: ${candidate.finishReason}`);
          }
          if (candidate.finishReason === "MAX_TOKENS") {
            throw new ProviderException("AI response was truncated");
          }
        }

        const text = candidate.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
        if (!text.trim()) {
          throw new ProviderException(`AI returned an empty response (model ${model}, finishReason ${candidate.finishReason ?? "unknown"})`);
        }

        return {
          text,
          finishReason: candidate.finishReason,
          tokensUsed: data.usageMetadata?.totalTokenCount,
          promptTokens: data.usageMetadata?.promptTokenCount,
          candidates: data.candidates?.length,
          modelUsed: model,
        };
      } catch (error: any) {
        lastError = error;
        if (error instanceof ProviderException) throw error;
        if (error.name === "AbortError") {
          if (attempt < maxRetries - 1) {
            logger.warn(`[GeminiProvider] Timeout (attempt ${attempt + 1}), retrying...`, { metadata: { model, timeoutMs } });
            continue;
          }
          // With a single attempt there were no retries — say so plainly.
          logger.error("[GeminiProvider] Request timed out", { metadata: { model, timeoutMs, attempts: maxRetries } });
          throw new ProviderException(
            maxRetries > 1 ? "AI request timed out after retries" : "AI request timed out"
          );
        }
        if (attempt < maxRetries - 1) {
          logger.warn(`[GeminiProvider] Request failed (attempt ${attempt + 1}):`, { metadata: { error: error.message } });
          await this.delay(1000 * (attempt + 1));
          continue;
        }
        throw new ProviderException(error.message || "AI request failed");
      } finally {
        clearTimeout(timeoutId);
      }
    }

    throw lastError || new ProviderException("AI request failed after all retries");
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
