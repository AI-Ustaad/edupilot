// hooks/useTeacher.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import type { CreateAssignmentInput, CreateLessonPlanInput, CreateBookInput, RecordBehaviorInput } from "@/validators/teacher";
import type { SkillsInput } from "@/validators/marks/MarksValidator";
import type { Assignment, BehaviorLog } from "@/types/teacher";

// 1. Assignments
export const useAssignments = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery<(Assignment & { id: string })[]>({
    queryKey: ["assignments", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/assignments");
      const data = res.data;
      return safeArray(data?.data || data);
    },
    staleTime: 0,
  });
};

export const useCreateAssignment = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: CreateAssignmentInput) => apiClient.post("/assignments", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["assignments"] });
      await queryClient.refetchQueries({ queryKey: ["assignments"] });
      showToast("Assignment created successfully!", "success");
    },
    onError: () => showToast("Failed to create assignment.", "error"),
  });
};

// Delete Assignment
export const useDeleteAssignment = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (id: string) => {
      return apiClient.delete(`/assignments/${id}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["assignments"] });
      await queryClient.refetchQueries({ queryKey: ["assignments"] });
      showToast("Assignment deleted successfully.", "success");
    },
    onError: () => {
      showToast("Failed to delete assignment.", "error");
    },
  });
};

// 2. Lesson Plans
export const useLessonPlans = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["lessonPlans", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/lesson-plans");
      const data = res.data;
      return safeArray(data?.data || data);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useCreateLessonPlan = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: CreateLessonPlanInput) => apiClient.post("/lesson-plans", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["lessonPlans", tenantId] });
      await queryClient.refetchQueries({ queryKey: ["lessonPlans", tenantId] });
      showToast("Lesson plan saved!", "success");
    },
  });
};

export const useDeleteLessonPlan = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/lesson-plans/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["lessonPlans", tenantId] });
      await queryClient.refetchQueries({ queryKey: ["lessonPlans", tenantId] });
      showToast("Lesson plan deleted!", "success");
    },
    onError: () => showToast("Failed to delete lesson plan.", "error"),
  });
};

// 3. Books (Manage Books & Book Center)
export const useBooks = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["books", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/books");
      const data = res.data;
      return safeArray(data?.data || data);
    },
    staleTime: 0,
  });
};

export const useCreateBook = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: CreateBookInput) => apiClient.post("/books", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["books"] });
      await queryClient.refetchQueries({ queryKey: ["books"] });
      showToast("Book added successfully!", "success");
    },
    onError: () => showToast("Failed to create book.", "error"),
  });
};

export const useDeleteBook = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/books/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["books"] });
      await queryClient.refetchQueries({ queryKey: ["books"] });
      showToast("Book deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete book.", "error"),
  });
};

// 4. Behavior Points
export const useRecordBehavior = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: RecordBehaviorInput) => apiClient.post("/behavior", data),
    onSuccess: async (data, variables) => {
      // 13 Dec write-test: history stayed empty/0 after a success toast —
      // the behaviorLogs query was never invalidated. Refresh history,
      // the student list and the 360 profile so total + history agree.
      // Audit 31: history STILL read empty after the toast, so merge
      // the log the server returned into the history cache first and
      // re-merge after refetch if a stale read overwrote it. The
      // toast must never claim success while history shows nothing.
      const returned = (data as any)?.data?.data?.log || (data as any)?.data?.log;
      const entry = returned || {
        id: `recorded-${variables.idempotencyKey || Date.now()}`,
        studentId: variables.studentId,
        points: variables.points,
        reason: variables.reason,
        createdAt: new Date().toISOString(),
      };
      const historyKey = ["behaviorLogs", tenantId, variables.studentId];
      const mergeEntry = () =>
        queryClient.setQueryData(historyKey, (old: any) => {
          const list = Array.isArray(old) ? old : [];
          return list.some((l: any) => l.id === entry.id) ? list : [entry, ...list];
        });
      mergeEntry();
      await queryClient.invalidateQueries({ queryKey: ["behaviorLogs"] });
      await queryClient.refetchQueries({ queryKey: ["behaviorLogs"] });
      mergeEntry();
      queryClient.invalidateQueries({ queryKey: ["student"] });
      queryClient.invalidateQueries({ queryKey: ["students"] });
      showToast("Behavior recorded!", "success");
    },
    onError: () => showToast("Failed to record behavior.", "error"),
  });
};

// Behavior history for a student (B14/N15 — the page must show what was recorded)
export const useBehaviorLogs = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery<(BehaviorLog & { id: string })[]>({
    queryKey: ["behaviorLogs", tenantId, studentId],
    queryFn: async () => {
      const res = await apiClient.get(`/behavior?studentId=${encodeURIComponent(studentId || "")}`);
      const data = res.data;
      return safeArray(data?.data || data);
    },
    enabled: !!studentId,
    staleTime: 0,
  });
};

// Delete one behavior log (DELETE /api/v1/behavior/[id]). The service
// reverses the points the log added to the student's total.
export const useDeleteBehaviorLog = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/behavior/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["behaviorLogs"] });
      await queryClient.invalidateQueries({ queryKey: ["student"] });
      showToast("Behavior entry deleted.", "success");
    },
    onError: () => {
      showToast("Failed to delete behavior entry.", "error");
    },
  });
};

// 5. Skills & Achievements (B13/N10) — records via the dedicated skills
// endpoint (/marks/skills), NOT the behavior endpoint. The old wiring posted
// skills to /behavior, so no skill was ever saved and the Audit Center
// showed a phantom second behavior entry instead.
export const useSkills = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery<Record<string, number>[]>({
    queryKey: ["skills", tenantId, studentId],
    queryFn: async () => {
      const res = await apiClient.get(`/marks/skills?studentId=${encodeURIComponent(studentId || "")}`);
      const data = res.data;
      return safeArray(data?.data || data);
    },
    enabled: !!studentId,
    staleTime: 0,
  });
};

export const useRecordSkill = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: SkillsInput) => apiClient.post("/marks/skills", data),
    onSuccess: async (data, variables) => {
      // Audit 31: Skills History read empty after a success toast.
      // Merge the skills the server returned into the history cache
      // and re-merge after refetch if a stale read overwrote it.
      const returned =
        (data as any)?.data?.data?.skills || (data as any)?.data?.skills || variables.skills || {};
      const historyKey = ["skills", tenantId, variables.studentId];
      const mergeEntry = () =>
        queryClient.setQueryData(historyKey, (old: any) => {
          const list: Record<string, number>[] = Array.isArray(old) ? old : [];
          const already = list.some((map) =>
            Object.entries(returned).every(([k, v]) => map?.[k] === v)
          );
          return already || Object.keys(returned).length === 0 ? list : [...list, returned];
        });
      mergeEntry();
      await queryClient.invalidateQueries({ queryKey: ["skills"] });
      await queryClient.refetchQueries({ queryKey: ["skills"] });
      mergeEntry();
      showToast("Skill recorded!", "success");
    },
    onError: () => showToast("Failed to record skill.", "error"),
  });
};

export const useDeleteSkill = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ studentId, skill }: { studentId: string; skill: string }) =>
      apiClient.delete(`/marks/skills?studentId=${encodeURIComponent(studentId)}&skill=${encodeURIComponent(skill)}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["skills"] });
      showToast("Skill deleted.", "success");
    },
    onError: () => showToast("Failed to delete skill.", "error"),
  });
};
