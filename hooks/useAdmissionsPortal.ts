// hooks/useAdmissionsPortal.ts
// Admin CRM data hooks for the online admissions pipeline (Top 10 #9).
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray, unwrapApiResponse } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";

export const useApplications = (stage?: AdmissionApplicationStage | "all") => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["admissions-portal", tenantId, stage || "all"],
    queryFn: async () => {
      const url =
        stage && stage !== "all"
          ? `/admissions/applications?stage=${stage}`
          : "/admissions/applications";
      const res = await apiClient.get(url);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useApplicationDetail = (id: string | null) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["admissions-portal", tenantId, "detail", id],
    queryFn: async () => {
      const res = await apiClient.get(`/admissions/applications/${id}`);
      return unwrapApiResponse(res);
    },
    enabled: !!id && !!tenantId && tenantId !== "unknown",
  });
};

export const useMoveApplicationStage = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ id, stage }: { id: string; stage: AdmissionApplicationStage }) => {
      const res = await apiClient.patch(`/admissions/applications/${id}`, { stage });
      return unwrapApiResponse(res);
    },
    onSuccess: () => {
      showToast("Application stage updated.", "success");
      queryClient.invalidateQueries({ queryKey: ["admissions-portal"] });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || "Failed to update application stage.";
      showToast(message, "error");
    },
  });
};

export const useAddApplicationNote = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const res = await apiClient.patch(`/admissions/applications/${id}`, { note });
      return unwrapApiResponse(res);
    },
    onSuccess: () => {
      showToast("Note added.", "success");
      queryClient.invalidateQueries({ queryKey: ["admissions-portal"] });
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message || "Failed to add note.";
      showToast(message, "error");
    },
  });
};

export const useEnrollApplication = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ id }: { id: string }) => {
      const res = await apiClient.post(`/admissions/applications/${id}/enroll`, {});
      return unwrapApiResponse(res);
    },
    onSuccess: (data: any) => {
      showToast(
        data?.studentId
          ? "Application enrolled — student created."
          : "Application enrolled.",
        "success"
      );
      queryClient.invalidateQueries({ queryKey: ["admissions-portal"] });
      queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || "Failed to enrol application.";
      showToast(message, "error");
    },
  });
};
