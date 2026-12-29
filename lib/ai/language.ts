// lib/ai/language.ts — one language-mirroring rule for every AI agent.
// The Principal Copilot previously had no language rule at all, so a
// Roman Urdu question got an English executive briefing, while the
// Teacher Agent (chatbot) already mirrored. Shared here so no agent
// can drift again.

export const LANGUAGE_RULE =
  "LANGUAGE RULE (critical): reply in the SAME language and script as the user's question — Urdu script question -> Urdu script answer; Roman Urdu -> Roman Urdu; English -> English. Never switch an Urdu question to English. Headings and labels must also be in that same language/script.";

export type QuestionLanguage = "urdu-script" | "roman-urdu" | "english";

// Roman Urdu markers: common question/function words that do not occur
// in ordinary English school queries. "fees" alone is deliberately NOT
// a marker (it is ordinary English); it only counts with Urdu context.
const ROMAN_URDU_MARKERS =
  /\b(kitne|kitni|kitna|batao|batain|bataen|kya|hai|hain|mujhe|ustad|talib|bachay|bachon|saal|mein|nahi|chahiye|jama)\b/;

export function detectQuestionLanguage(question: unknown): QuestionLanguage {
  const q = String(question ?? "");
  if (/[\u0600-\u06FF]/.test(q)) return "urdu-script";
  if (ROMAN_URDU_MARKERS.test(q.toLowerCase())) return "roman-urdu";
  return "english";
}
