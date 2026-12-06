// hooks/useAI.ts
import { useMutation } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeObject, safeArray } from "@/lib/api/safeResponse";

// 🤖 Ask AI Chatbot
export const useAskChatbot = () => {
  return useMutation({
    mutationFn: async (question: string) => {
      const res = await apiClient.post("/ai/chatbot", { question });
      return safeObject(res); // Returns { answer: "..." }
    },
  });
};

// 📝 Generate AI Exam Questions
export const useGenerateExamQuestions = () => {
  return useMutation({
    mutationFn: async (data: { className: string; subject: string; topic: string; difficulty: string }) => {
      const res = await apiClient.post("/ai/exam-questions", data);
      return safeObject(res); // Returns { mcqs: [...], shortAnswers: [...], longAnswer: {...} }
    },
  });
};

// 📅 Generate AI Timetable
export const useGenerateTimetable = () => {
  return useMutation({
    mutationFn: async (data: { classes: string[]; days: string[]; periods: number; subjects: string[]; teachers: string[] }) => {
      // AI generation is long-running: the global 15 s client timeout fired
      // before the server answered (rows 20 + 59, 6 Dec). Give this call 60 s.
      const res = await apiClient.post("/ai/timetable", data, { timeout: 60000 });
      return safeArray(res);
    },
  });
};

// 📝 Generate AI Report Comments
export const useGenerateReportComments = () => {
  return useMutation({
    mutationFn: async (data: any) => {
      const res = await apiClient.post("/ai/report-comments", data);
      return safeObject(res);
    },
  });
};

// 📚 AI Smart Book Center
export const useAskSmartBookCenter = () => {
  return useMutation({
    mutationFn: async (data: any) => {
      const res = await apiClient.post("/ai/smart-book-center", data);
      return safeObject(res);
    },
  });
};
