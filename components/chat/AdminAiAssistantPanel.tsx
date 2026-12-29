"use client";
// Muse AI Assistant panel inside Admin Chat (29 Dec 2026, user order:
// "admin chat mein Muse AI assistant chat hona chahiye").
//
// It talks to the EXISTING /api/v1/ai/chatbot route — same Gemini
// provider config (GEMINI_API_KEY in Vercel env) and same B27 quota
// guard, untouched. If the key/quota is unavailable the route's honest
// error/fallback is shown as-is; this panel never invents an answer.
import { useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles } from "lucide-react";
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";

interface AiMsg { role: "user" | "assistant"; text: string }

const SUGGESTIONS = [
  "How many students are enrolled?",
  "Fee collection summary batao",
  "Kitne staff members hain?",
];

export default function AdminAiAssistantPanel() {
  const [msgs, setMsgs] = useState<AiMsg[]>([
    { role: "assistant", text: "Assalamualaikum! Main aapka Muse AI Assistant hoon. School ke baray mein kuch bhi poochein — students, fees, staff, timetable." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const ask = async (raw: string) => {
    const question = raw.trim();
    if (!question || busy) return;
    setMsgs((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setBusy(true);
    try {
      // AI generation routinely exceeds the shared 15s client timeout
      // (Gemini provider budget is 25s x 2 attempts); without this the
      // request aborts with no response and surfaces as "Network Error".
      const res: any = await apiClient.post("/ai/chatbot", { question }, { timeout: 60000 });
      const answer = safeObject(res)?.answer;
      setMsgs((m) => [...m, {
        role: "assistant",
        text: answer || "AI Assistant ne jawab nahi diya. Dobara try karein.",
      }]);
    } catch (err: any) {
      const serverMsg = err?.response?.data?.message || err?.response?.data?.error;
      setMsgs((m) => [...m, {
        role: "assistant",
        text: serverMsg
          ? `AI Assistant abhi available nahi: ${serverMsg}`
          : "AI Assistant abhi available nahi (provider key/quota check karein). Parent chat phir bhi kaam kar raha hai.",
      }]);
    } finally {
      setBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="p-4 border-b border-gray-100 bg-gradient-to-r from-violet-50 to-blue-50 flex items-center gap-3">
        <div className="w-10 h-10 bg-violet-600 text-white rounded-full flex items-center justify-center">
          <Bot size={20} />
        </div>
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-1">
            Muse AI Assistant <Sparkles size={14} className="text-violet-500" />
          </h2>
          <p className="text-xs text-gray-500">School data par sawal poochein — Urdu ya English</p>
        </div>
      </div>

      <div className="flex-1 bg-gray-50 p-4 overflow-y-auto space-y-3">
        {msgs.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] p-3 rounded-2xl shadow-sm whitespace-pre-wrap text-sm ${
              m.role === "user"
                ? "bg-violet-600 text-white rounded-br-none"
                : "bg-white border border-gray-200 text-gray-800 rounded-bl-none"
            }`}>
              {m.text}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="bg-white border border-gray-200 rounded-2xl rounded-bl-none p-3 shadow-sm">
              <Loader2 size={16} className="animate-spin text-violet-500" />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="px-4 pt-2 bg-white flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => ask(s)}
            disabled={busy}
            className="text-xs bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 rounded-full px-3 py-1 disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>
      <div className="p-4 bg-white">
        <form
          onSubmit={(e) => { e.preventDefault(); ask(input); }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="AI Assistant se poochein..."
            className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-violet-500"
          />
          <button
            type="submit"
            disabled={!input.trim() || busy}
            className="bg-violet-600 hover:bg-violet-700 text-white p-3 rounded-xl transition disabled:opacity-50"
          >
            <Send size={20} />
          </button>
        </form>
      </div>
    </div>
  );
}
