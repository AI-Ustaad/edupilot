// interfaces/IAIGateway.ts
import { OCRResult, DocumentType, AIProviderConfig } from "@/types/ocr";

export interface IAIGateway {
  processDocument(
    buffer: Buffer,
    mimeType: string,
    documentType: DocumentType,
    tenantId: string,
    userId: string,
    options?: ProcessDocumentOptions
  ): Promise<OCRResult>;

  getProvider(): string;
}

// Per-call attempt budget for a document extraction. OCRService passes a
// single long attempt (45 s, no retry) because the OCR client aborts at
// 55 s and the Vercel route caps at 60 s — two 25 s provider attempts burn
// the whole window under provider load before any answer comes back.
export interface ProcessDocumentOptions {
  timeoutMs?: number;
  maxRetries?: number;
  // Per-call model override. OCRService passes the lite model (see
  // OCRService.OCR_MODEL); other callers omit it and keep the default.
  model?: string;
}

export interface GenerateContentOptions {
  responseMimeType?: string;
  temperature?: number;
  maxOutputTokens?: number;
  // Per-call override of the provider defaults (config timeout / maxRetries).
  // Only honoured when a positive number is given; otherwise the provider
  // default applies. Used by the OCR path for one long attempt.
  timeoutMs?: number;
  maxRetries?: number;
  // Per-call model override, resolved through resolveGeminiModel (empty or
  // retired names fall back to the configured default). Used by the OCR
  // path for the lite model; every other caller omits it.
  model?: string;
}

export interface AIProvider {
  name: string;
  generateContent(
    prompt: string,
    systemInstruction?: string,
    file?: { data: string; mimeType: string },
    options?: GenerateContentOptions
  ): Promise<AIProviderResponse>;
  isAvailable(): boolean;
  getConfig(): AIProviderConfig;
}

export interface AIProviderResponse {
  text: string;
  finishReason?: string;
  tokensUsed?: number;
  promptTokens?: number;
  candidates?: number;
  // The model that actually served the call (per-call override or the
  // configured default). Callers report this as modelUsed so the audit and
  // telemetry name the real model.
  modelUsed?: string;
}

export interface DocumentStrategy {
  type: DocumentType;
  buildPrompt(fileBuffer?: Buffer): string;
  buildSystemInstruction(): string;
  validateResponse(data: any): boolean;
  calculateConfidence(data: any): number;
  normalize(data: any): any;
  extractJson(text: string): any;
}
