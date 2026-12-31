// hooks/useAdmin.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

// 1. Academic Year
export const useAcademicYears = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["academicYears", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/academic-year")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useSaveAcademicYear = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: any) => apiClient.post("/academic-year", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["academicYears", tenantId] });
      showToast("Academic Year saved successfully!", "success");
    },
    onError: () => showToast("Failed to save Academic Year.", "error"),
  });
};

export const useSetCurrentAcademicYear = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.post(`/academic-year/${id}/set-current`, {}),
    onSuccess: async () => {
      // The list (Current badges) and every page reading the current
      // year (Promote, Exams, Marks, ...) must agree immediately.
      await queryClient.invalidateQueries({ queryKey: ["academicYears", tenantId] });
      await queryClient.invalidateQueries({ queryKey: ["currentAcademicYear", tenantId] });
      showToast("Current academic year updated.", "success");
    },
    onError: (err: any) =>
      showToast(extractErrorMessage(err, "Failed to set the current academic year."), "error"),
  });
};

export const useDeleteAcademicYear = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/academic-year/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["academicYears", tenantId] });
      await queryClient.invalidateQueries({ queryKey: ["currentAcademicYear", tenantId] });
      showToast("Academic year deleted.", "success");
    },
    onError: (err: any) =>
      showToast(extractErrorMessage(err, "Failed to delete the academic year."), "error"),
  });
};

// 3. Audit Logs
export const useAuditLogs = (search = "") => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const term = search.trim();
  return useQuery({
    // 10 Dec 2026 re-audit #46: the search term is part of the key and is
    // sent to the server, which searches a 1000-record window. The old
    // client-only filter over the latest 100 could never return matches
    // older than the window ("behavior" → 5, not 8).
    queryKey: ["audit", tenantId, term],
    queryFn: async () =>
      safeArray(await apiClient.get("/audit", { params: term ? { search: term } : {} })),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

// 4. Buses
export const useBuses = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["buses", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/buses")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useSaveBus = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: any) => apiClient.post("/buses", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["buses"] });
      await queryClient.refetchQueries({ queryKey: ["buses"] });
      showToast("Bus added successfully!", "success");
    },
    onError: () => showToast("Failed to add bus.", "error"),
  });
};

export const useDeleteBus = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/buses/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["buses"] });
      await queryClient.refetchQueries({ queryKey: ["buses"] });
      showToast("Bus deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete bus.", "error"),
  });
};

// 4b. Transport (feature #8): routes with ordered stops, drivers, student
// assignments and per-trip boarding attendance.
export const useTransportRoutes = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["transportRoutes", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/transport/routes")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useSaveTransportRoute = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: any) =>
      data.id ? apiClient.put(`/transport/routes/${data.id}`, data) : apiClient.post("/transport/routes", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportRoutes"] });
      showToast("Route saved successfully!", "success");
    },
    onError: () => showToast("Failed to save route.", "error"),
  });
};

export const useDeleteTransportRoute = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/transport/routes/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportRoutes"] });
      showToast("Route deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete route.", "error"),
  });
};

export const useTransportDrivers = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["transportDrivers", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/transport/drivers")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useSaveTransportDriver = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: any) =>
      data.id ? apiClient.put(`/transport/drivers/${data.id}`, data) : apiClient.post("/transport/drivers", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportDrivers"] });
      await queryClient.invalidateQueries({ queryKey: ["transportRoutes"] });
      showToast("Driver saved successfully!", "success");
    },
    onError: () => showToast("Failed to save driver.", "error"),
  });
};

export const useDeleteTransportDriver = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/transport/drivers/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportDrivers"] });
      await queryClient.invalidateQueries({ queryKey: ["transportRoutes"] });
      showToast("Driver deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete driver.", "error"),
  });
};

export const useTransportAssignedStudents = (routeId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["transportAssigned", tenantId, routeId || "none"],
    queryFn: async () => safeArray(await apiClient.get(`/transport/assignments?routeId=${routeId}`)),
    enabled: !!tenantId && tenantId !== "unknown" && !!routeId,
    staleTime: 30_000,
  });
};

export const useAssignTransportStudent = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: { studentId: string; routeId: string | null; stopId: string | null }) =>
      apiClient.post("/transport/assignments", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportAssigned"] });
      showToast("Student transport updated!", "success");
    },
    onError: () => showToast("Failed to update student transport.", "error"),
  });
};

export const useTransportBoarding = (routeId?: string, tripDate?: string, direction?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["transportBoarding", tenantId, routeId || "none", tripDate || "", direction || ""],
    queryFn: async () =>
      safeArray(await apiClient.get(`/transport/boarding?routeId=${routeId}&tripDate=${tripDate}&direction=${direction}`)),
    enabled: !!tenantId && tenantId !== "unknown" && !!routeId && !!tripDate && !!direction,
    staleTime: 10_000,
  });
};

export const useMarkBoarding = () => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: { routeId: string; tripDate: string; direction: string; studentId: string; stopId?: string | null; status: string }) =>
      apiClient.post("/transport/boarding", data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["transportBoarding"] });
    },
    onError: () => showToast("Failed to mark boarding.", "error"),
  });
};

// 5. Users & Roles
export const useUsers = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["users", tenantId],
    queryFn: async () => safeArray(await apiClient.get("/admin/users")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useUpdateUserRole = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ uid, role }: { uid: string; role: string }) => 
      apiClient.post("/admin/users/role", { uid, role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users", tenantId] });
      showToast("User role updated successfully!", "success");
    },
    onError: () => showToast("Failed to update role.", "error"),
  });
};

export const useCreateUser = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: { email: string; role: string; password?: string; name?: string }) => {
      return apiClient.post("/create-user", {
        email: data.email,
        role: data.role,
        // Audit 31: never fall back to a known default password —
        // the admin must set the initial password explicitly.
        password: data.password,
        name: data.name || data.email.split("@")[0],
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users", tenantId] });
      showToast("User created and invited successfully!", "success");
    },
    onError: (err: any) => {
      // B12 follow-up: route through extractErrorMessage() so a platform
      // error object can never reach the toast and crash the app.
      showToast(extractErrorMessage(err, "Failed to create user."), "error");
    },
  });
};

// 6. White Label (Branding)
export const useBranding = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["branding", tenantId],
    queryFn: async () => safeObject(await apiClient.get("/settings/whitelabel")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 30_000,
  });
};

export const useUpdateBranding = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: any) => apiClient.put("/settings/whitelabel", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branding", tenantId] });
      showToast("Branding updated successfully!", "success");
    },
    onError: () => showToast("Failed to update branding.", "error"),
  });
};

// 7. Promote Students
export const usePromoteStudents = () => {
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async () => apiClient.post("/students/promote", {}),
    onSuccess: () => showToast("Students promoted successfully!", "success"),
    onError: () => showToast("Failed to promote students.", "error"),
  });
};

// 8. 🚀 Feature Flags Hook
export const useFeatureFlags = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["featureFlags", user?.tenantId],
    queryFn: async () => safeObject(await apiClient.get("/admin/feature-flags")),
    enabled: !!user?.tenantId,
  });
};

// 🚀 Toggle Feature Flag Mutation
export const useToggleFeatureFlag = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { showToast } = useToast();
  
  return useMutation({
    mutationFn: async (data: { feature: string; enabled: boolean }) => {
      return apiClient.post("/admin/feature-flags", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["featureFlags", user?.tenantId] });
      showToast("Feature updated successfully!", "success");
    },
    onError: () => showToast("Failed to update feature.", "error"),
  });
};
