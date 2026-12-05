export const dynamic = 'force-dynamic';
// B12 server-side upload (5 Dec 2026): the browser-to-Storage resumable
// path is dead — every live attempt fails (stall at 0% or immediate
// storage/unknown), most likely because the Storage bucket has no CORS
// config for this origin (unproven — the owner console step is still
// open). This route takes the file bytes from the browser instead and
// uploads them with the Firebase Admin SDK, which makes no browser
// request to Storage at all, so no CORS preflight is involved.
// Vercel limits shape this route: serverless request bodies cap at
// 4.5 MB, so files are capped at 4 MB with a clear error above it; the
// function runs at most 60 s (maxDuration).
export const maxDuration = 60;
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createErrorResponse, createApiResponse } from "@/lib/api/response";
import { UploadService } from "@/services/upload.service";
import { VideoLectureService } from "@/services/video-lecture.service";
import { logger } from "@/lib/logger/logger";
import { serverEnv } from "@/lib/env.server";
import type { TenantContext } from "@/types/api";

const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-msvideo", "video/x-matroska"];
// Vercel serverless request bodies cap at 4.5 MB (FUNCTION_PAYLOAD_TOO_LARGE
// above it). 4 MB leaves headroom for the multipart framing.
const MAX_VIDEO_BYTES = 4 * 1024 * 1024;

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.videoLectures.create)(async (req: Request, { tenantId, user }: TenantContext) => {
        const formData = await req.formData();
        const file = formData.get("file") as File | null;
        const title = String(formData.get("title") || "").trim();
        const description = String(formData.get("description") || "").trim();
        const classGrade = String(formData.get("classGrade") || "").trim();
        const subject = String(formData.get("subject") || "").trim();

        // Validate the required fields BEFORE touching storage so a
        // rejected upload never leaves an orphaned object in the bucket.
        if (!title || !classGrade || !subject) {
          return createErrorResponse(400, "Title, class and subject are required");
        }
        if (!file || file.size === 0) {
          return createErrorResponse(400, "A video file is required");
        }
        if (file.type && !ALLOWED_VIDEO_TYPES.includes(file.type)) {
          return createErrorResponse(400, "Invalid video type. Allowed: MP4, WebM, MOV, AVI, MKV");
        }
        if (file.size > MAX_VIDEO_BYTES) {
          return createErrorResponse(400, "Video is too large for server upload (max 4 MB). For a larger lecture, compress the video or ask the project owner about the direct-upload option.");
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        let videoUrl: string;
        try {
          const uploadService = new UploadService();
          videoUrl = await uploadService.uploadFile(
            buffer,
            `${Date.now()}_${safeFileName(file.name)}`,
            file.type || "video/mp4",
            `videos/${tenantId}`,
            true // makePublic: permanent Firebase download-token URL (same shape as the client path's getDownloadURL)
          );
        } catch (error) {
          // B12 diagnosability (5 Dec 2026): the original Storage error
          // was discarded here, so a live failure (404 vs 403, bucket
          // name, permission) was recorded nowhere — not even in Vercel
          // logs. Log it server-side BEFORE rethrowing the generic
          // user-facing error. The banner stays generic: no internals
          // leak to the UI.
          logger.error("[VideoUpload] Storage upload failed", {
            metadata: {
              bucket: serverEnv.storageBucket,
              fileName: file.name,
              folder: `videos/${tenantId}`,
              error: (error as any)?.message,
              code: (error as any)?.code,
            },
          });
          // No data-URL fallback here by design: recording a URL for an
          // object that was never stored is exactly how B12 produced
          // "Watch Now" 404s behind a success toast. Fail honestly.
          throw new Error("Video upload to storage failed. Please check your connection and try again.");
        }

        const service = new VideoLectureService();
        const lecture = await service.create(
          { title, description, classGrade, subject, videoUrl, schoolId: tenantId },
          tenantId,
          user.uid
        );
        return createApiResponse(201, lecture, "Video lecture created");
      })
    )
  )
);
