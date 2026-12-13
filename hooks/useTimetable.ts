// hooks/useTimetable.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

// 🔄 Fetch Timetable
export const useTimetable = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["timetable", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/timetable");
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

// ✨ Create Timetable Entry
export const useCreateTimetableEntry = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (data: any) => {
      return apiClient.post("/timetable", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["timetable", tenantId] });
      showToast("Timetable entry added successfully!", "success");
    },
    onError: (error: any) => {
      // B12 follow-up: the old chain passed the raw axios error field
      // straight to the toast; Vercel platform errors carry that field
      // as an OBJECT, React threw rendering it, and the whole app landed
      // on the "Critical System Error" page. Always coerce to a string.
      showToast(extractErrorMessage(error, "Failed to add timetable entry."), "error");
    },
  });
};

// 🗑️ Delete Timetable Entry
export const useDeleteTimetableEntry = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (id: string) => {
      return apiClient.delete(`/timetable?id=${id}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["timetable", tenantId] });
      await queryClient.refetchQueries({ queryKey: ["timetable", tenantId] });
      showToast("Timetable entry deleted.", "success");
    },
    onError: (error: any) => {
      showToast(extractErrorMessage(error, "Failed to delete timetable entry."), "error");
    },
  });
};
