export const dynamic = 'force-dynamic';
// B12 server-side upload (5 Dec 2026): the browser-to-Storage resumable
// path is dead, and the Firebase Admin SDK server path is dead too —
// the Firebase project edupilot-d262f has NO Storage bucket at all
// (never provisioned; Spark plan, Storage needs Blaze), so every Admin
// SDK save failed with GCS 404 "The specified bucket does not exist"
// (root cause found 5 Dec 12:07 from Vercel logs). This route now takes
// the file bytes from the browser and uploads them to the Vercel Blob
// public store "edupilot-videos-public" (free tier) via @vercel/blob
// put() with access: 'public', so the returned URL is directly playable.
// Vercel limits shape this route: serverless request bodies cap at
// 4.5 MB, so files are capped at 4 MB with a clear error above it; the
// function runs at most 60 s (maxDuration).
export const maxDuration = 60;
import { put } from "@vercel/blob";
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createErrorResponse, createApiResponse } from "@/lib/api/response";
import { VideoLectureService } from "@/services/video-lecture.service";
import { logger } from "@/lib/logger/logger";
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
        // rejected upload never leaves an orphaned blob in the store.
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
        const pathname = `videos/${tenantId}/${Date.now()}_${safeFileName(file.name)}`;
        let videoUrl: string;
        try {
          // put() resolves its token from BLOB_READ_WRITE_TOKEN, which
          // Vercel sets on the edupilot project pointing at the public
          // store "edupilot-videos-public". Public access means the
          // returned URL plays directly, with no signing step.
          const blob = await put(pathname, buffer, {
            access: "public",
            contentType: file.type || "video/mp4",
          });
          videoUrl = blob.url;
        } catch (error) {
          // B12 diagnosability (5 Dec 2026): the original Storage error
          // was discarded here, so a live failure (404 vs 403, bucket
          // name, permission) was recorded nowhere — not even in Vercel
          // logs. Log it server-side BEFORE rethrowing the generic
          // user-facing error. The banner stays generic: no internals
          // leak to the UI.
          logger.error("[VideoUpload] Storage upload failed", {
            metadata: {
              fileName: file.name,
              pathname,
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
