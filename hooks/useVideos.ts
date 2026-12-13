// hooks/useVideos.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { uploadVideoViaServer } from "@/lib/storage/serverUpload";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

export const useVideos = (classGrade?: string, subject?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["videos", tenantId, classGrade, subject],
    queryFn: async () => safeArray(await apiClient.get("/video-lectures", { params: { classGrade, subject } })),
  });
};

export const useUploadVideo = (onProgress?: (bytesTransferred: number, totalBytes: number) => void) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (formData: FormData) => {
      // B12 server-side upload (5 Dec 2026): the browser-to-Storage
      // resumable path is dead (stall at 0% / immediate storage/unknown on
      // every live attempt), so the bytes now go to
      // POST /api/v1/video-lectures/upload, which stores them with the
      // Firebase Admin SDK and creates the lecture record in one call.
      // uploadVideoToStorage (client resumable path) is intentionally NOT
      // used here — it stays in the codebase untouched, but nothing calls
      // it from the upload flow anymore.
      const file = formData.get("file") as File | null;
      const videoUrl = String(formData.get("videoUrl") || "").trim();
      if (!file && videoUrl) {
        // URL lecture (YouTube/external): no bytes to upload — create the
        // record directly. API validates title/class/subject/videoUrl.
        if (!/^https?:\/\//i.test(videoUrl)) throw new Error("Video URL must start with http:// or https://");
        return apiClient.post("/video-lectures", {
          title: String(formData.get("title") || ""),
          description: String(formData.get("description") || ""),
          classGrade: String(formData.get("classGrade") || ""),
          subject: String(formData.get("subject") || ""),
          videoUrl,
        });
      }
      if (!file) throw new Error("A video file or a video URL is required.");
      return uploadVideoViaServer(formData, { onProgress });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["videos"] });
      await queryClient.refetchQueries({ queryKey: ["videos"] });
      showToast("Video lecture uploaded successfully!", "success");
    },
    onError: (err: any) => {
      // B12 rework: the toast message MUST be a string. The old code passed
      // err?.response?.data?.error straight through; Vercel platform errors
      // carry that field as an OBJECT, React threw rendering it, and the
      // whole app landed on the "Critical System Error" page.
      showToast(extractErrorMessage(err, "Failed to upload video lecture."), "error");
    },
  });
};

export const useDeleteVideo = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (id: string) => {
      return apiClient.delete(`/video-lectures?id=${id}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["videos"] });
      await queryClient.refetchQueries({ queryKey: ["videos"] });
      showToast("Video lecture deleted successfully.", "success");
    },
    onError: (err: any) => {
      // Same crash vector as the upload handler: coerce to a string first.
      showToast(extractErrorMessage(err, "Failed to delete video lecture."), "error");
    },
  });
};
