// hooks/useExams.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import type { SaveMarkInput } from "@/validators/marks";
import { queueOffline } from "@/components/gap/OfflineQueueBanner";

// Fetch Marks by Class, Section, Term, (Optional) Subject
export const useMarks = (classGrade: string, section: string, term: string, subject?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["marks", tenantId, classGrade, section, term, subject || "all"],
    queryFn: async () => {
      if (!classGrade || !section || !term) return [];
      const params: Record<string, string> = { classGrade, section, term };
      if (subject) params.subject = subject;
      const res = await apiClient.get("/marks", { params });
      return safeArray(res);
    },
    enabled: !!tenantId && !!classGrade && !!section && !!term,
  });
};

// Save Single or Bulk Marks
export const useSaveMarks = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useMutation({
    mutationFn: async (data: SaveMarkInput) => {
      // Gap point 8: offline-first marks queue, sync on reconnect.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueOffline({ id: `marks-${Date.now()}`, kind: "marks", payload: data, queuedAt: new Date().toISOString() });
        return { queuedOffline: 1 } as any;
      }
      return apiClient.post("/marks", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marks"] });
      queryClient.invalidateQueries({ queryKey: ["results"] });
      queryClient.invalidateQueries({ queryKey: ["student"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["transcripts"] });
      queryClient.invalidateQueries({ queryKey: ["parent-results"] });
    },
  });
};

// Delete Mark (soft delete)
export const useDeleteMark = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useMutation({
    mutationFn: async (id: string) => {
      return apiClient.delete(`/marks?id=${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marks", tenantId] });
    },
  });
};

// Fetch Quizzes
export const useQuizzes = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["quizzes", user?.tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/quizzes");
      return safeArray(res);
    },
    enabled: !!user?.tenantId,
  });
};

// Submit Quiz
export const useSubmitQuiz = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useMutation({
    mutationFn: async (data: { quizId: string; studentId: string; studentName?: string; answers: { selected: string }[] }) => {
      return apiClient.post("/quizzes/submit", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["quizzes", tenantId] });
    },
  });
};

// Fetch Quiz Results/Submissions
export const useQuizResults = (quizId: string | null) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["quiz-results", user?.tenantId, quizId],
    queryFn: async () => {
      if (!quizId) return [];
      const res = await apiClient.get("/quizzes/results", { params: { quizId } });
      return safeArray(res);
    },
    enabled: !!user?.tenantId && !!quizId,
  });
};
