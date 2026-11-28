"use client";
import { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { Loader2, Sparkles, Clipboard, Check } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";

// 🚀 Layered Architecture Hooks
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";
import { useGenerateExamQuestions } from "@/hooks/useAI";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { extractUniqueClasses } from "@/lib/utils/formatClassLabel";

export default function AIExamQuestionsPage() {
  const [className, setClassName] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState("Medium");
  const [examData, setExamData] = useState<any>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // 1. Fetch Live Classes & Subjects
  const { data: classesData = [] } = useClasses();
  const { data: settings } = useSettings();
  const subjects = settings?.subjects || [];
  const uniqueClasses = useMemo(() => extractUniqueClasses(classesData), [classesData]);

  // 2. AI Mutation Hook
  const generateExamMutation = useGenerateExamQuestions();

  const generateExam = async () => {
    if (!className || !subject || !topic.trim()) {
      setError("Please fill all fields.");
      return;
    }
    setError("");
    setExamData(null);

    generateExamMutation.mutate(
      { className, subject, topic, difficulty },
      {
        onSuccess: (data) => {
          setExamData(data);
        },
        onError: (err: any) => {
          // B12 follow-up: the old chain passed the raw axios error field
          // straight into the page error state; Vercel platform errors
          // carry that field as an OBJECT, React threw rendering it, and
          // the whole app landed on the "Critical System Error" page.
          // Always coerce to a string.
          setError(extractErrorMessage(err, "Failed to generate questions. Please try again."));
        }
      }
    );
  };

  const copyToClipboard = () => {
    if (!examData) return;
    let text = "MCQs:\n";
    examData.mcqs.forEach((mcq: any, i: number) => {
      text += `${i + 1}. ${mcq.question}\n`;
      mcq.options.forEach((opt: string) => text += `   ${opt}\n`);
      text += `   Correct: ${mcq.correct}\n\n`;
    });
    text += "Short Answers:\n";
    examData.shortAnswers.forEach((sa: any, i: number) => {
      text += `${i + 1}. ${sa.question}\n   Answer: ${sa.modelAnswer}\n\n`;
    });
    text += "Long Answer:\n";
    text += `${examData.longAnswer.question}\nAnswer: ${examData.longAnswer.modelAnswer}`;
    
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const inputClass = "w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <div className="flex items-center gap-3 border-b pb-4">
        <Sparkles className="text-blue-600" size={32} />
        <div>
          <h1 className="text-2xl font-black text-gray-900">AI Exam Question Generator</h1>
          <p className="text-gray-500 text-sm">Instantly create MCQs, short, and long questions.</p>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4 shadow-sm">
        <div>
          <label className="text-sm font-bold text-gray-700 mb-1 block">Class</label>
          <select value={className} onChange={e => setClassName(e.target.value)} className={inputClass} required>
            <option value="">Select Class</option>
            {uniqueClasses.map((cls: string) => <option key={cls} value={cls}>{cls}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-bold text-gray-700 mb-1 block">Subject</label>
          <select value={subject} onChange={e => setSubject(e.target.value)} className={inputClass} required>
            <option value="">Select Subject</option>
            {subjects.map((s: string) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-bold text-gray-700 mb-1 block">Topic</label>
          <input type="text" value={topic} onChange={e => setTopic(e.target.value)} placeholder="e.g., Quadratic Equations" className={inputClass} />
        </div>
        <div>
          <label className="text-sm font-bold text-gray-700 mb-1 block">Difficulty</label>
          <select value={difficulty} onChange={e => setDifficulty(e.target.value)} className={inputClass}>
            <option>Easy</option><option>Medium</option><option>Hard</option>
          </select>
        </div>

        <RequirePermission permissions={[PERMISSIONS.ai.view, PERMISSIONS.exams.manage, PERMISSIONS.exams.view]}>
          <button 
            onClick={generateExam} 
            disabled={generateExamMutation.isPending} 
            className="col-span-1 md:col-span-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition mt-2 disabled:opacity-50"
          >
            {generateExamMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />}
            {generateExamMutation.isPending ? "Generating..." : "Generate Exam Questions"}
          </button>
        </RequirePermission>
      </div>

      {error && <div className="bg-red-50 text-red-600 p-4 rounded-xl border border-red-200 font-bold">{error}</div>}

      {examData && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white border border-gray-200 rounded-2xl p-6 space-y-6 shadow-sm">
          <div className="flex justify-between items-center border-b pb-4">
            <h2 className="text-xl font-bold text-gray-900">Generated Questions</h2>
            <button onClick={copyToClipboard} className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-bold text-sm transition">
              {copied ? <Check size={16} className="text-green-600" /> : <Clipboard size={16} />}
              {copied ? "Copied!" : "Copy All"}
            </button>
          </div>

          <div>
            <h3 className="text-lg font-bold text-blue-600 mb-3">MCQs</h3>
            {examData.mcqs?.map((mcq: any, i: number) => (
              <div key={i} className="mb-4 p-4 bg-gray-50 border border-gray-100 rounded-xl">
                <p className="font-semibold text-gray-900">{i + 1}. {mcq.question}</p>
                <ul className="ml-5 mt-2 space-y-1 text-gray-700">
                  {mcq.options?.map((opt: string, j: number) => <li key={j}>{opt}</li>)}
                </ul>
                <p className="text-sm text-green-600 font-bold mt-2">Correct: {mcq.correct}</p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-lg font-bold text-purple-600 mb-3">Short Answer Questions</h3>
            {examData.shortAnswers?.map((sa: any, i: number) => (
              <div key={i} className="mb-4 p-4 bg-gray-50 border border-gray-100 rounded-xl">
                <p className="font-semibold text-gray-900">{i + 1}. {sa.question}</p>
                <p className="text-gray-600 mt-2"><span className="font-bold">Model Answer:</span> {sa.modelAnswer}</p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-lg font-bold text-orange-500 mb-3">Long Answer Question</h3>
            <div className="p-4 bg-gray-50 border border-gray-100 rounded-xl">
              <p className="font-semibold text-gray-900">{examData.longAnswer?.question}</p>
              <p className="text-gray-600 mt-2"><span className="font-bold">Model Answer:</span> {examData.longAnswer?.modelAnswer}</p>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
