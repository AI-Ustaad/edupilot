// hooks/useHealth.ts
// React Query hooks for student health records (Top 10 feature #4).
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { QueryKeys } from "@/lib/api/queryKeys";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import type { HealthRecordInput } from "@/types/health";

function enabledFor(user: any, role: string) {
  return Boolean(user?.tenantId && user.tenantId !== "unknown" && user?.role === role);
}

// Class Health is also an admin surface (menu + API admin branch); the
// teacher-only gate meant admins never fetched and saw the empty state.
const TEACHER_HEALTH_ROLES = new Set([
  "teacher",
  "admin",
  "schoolAdmin",
  "principal",
  "superAdmin",
  "super_admin",
  "super-admin",
]);

export const useAdminHealth = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: QueryKeys.healthRecord(tenantId, studentId || ""),
    queryFn: async () => safeObject(await apiClient.get(`/admin/health/${studentId}`)),
    enabled: !!studentId && !!tenantId && tenantId !== "unknown",
  });
};

export const useHealthDirectory = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: QueryKeys.healthDirectory(tenantId),
    queryFn: async () => {
      const res: any = safeObject(await apiClient.get("/admin/health"));
      return safeArray(res?.students);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useTeacherHealth = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: QueryKeys.teacherHealth(tenantId, studentId || "all"),
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/teacher/health${qs}`);
      return studentId ? safeObject(res) : safeArray(res);
    },
    enabled: Boolean(user?.tenantId && user.tenantId !== "unknown" && TEACHER_HEALTH_ROLES.has(user?.role)),
  });
};

export const useParentHealth = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: QueryKeys.parentHealth(tenantId, studentId || "all"),
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/health${qs}`);
      return studentId ? safeObject(res) : safeArray(res);
    },
    enabled: enabledFor(user, "parent"),
  });
};

export const useUpsertHealth = (studentId: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (input: HealthRecordInput) =>
      apiClient.put(`/admin/health/${studentId}`, input),
    onSuccess: async () => {
      showToast("Health record saved.", "success");
      await queryClient.invalidateQueries({ queryKey: QueryKeys.healthRecord(tenantId, studentId) });
      await queryClient.invalidateQueries({ queryKey: QueryKeys.healthDirectory(tenantId) });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || err?.response?.data?.error || "Failed to save health record.";
      showToast(message, "error");
    },
  });
};

export const useDeleteHealth = (studentId: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async () => apiClient.delete(`/admin/health/${studentId}`),
    onSuccess: async () => {
      showToast("Health record deleted.", "success");
      await queryClient.invalidateQueries({ queryKey: QueryKeys.healthRecord(tenantId, studentId) });
      await queryClient.invalidateQueries({ queryKey: QueryKeys.healthDirectory(tenantId) });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || err?.response?.data?.error || "Failed to delete health record.";
      showToast(message, "error");
    },
  });
};
