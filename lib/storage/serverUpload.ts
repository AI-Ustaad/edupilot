// B12 server-side upload client (5 Dec 2026): POST the video FormData to
// /api/v1/video-lectures/upload with XMLHttpRequest, which reports real
// upload progress (fetch has no upload-progress events). The server
// uploads the bytes with the Firebase Admin SDK, so the browser never
// talks to Firebase Storage directly and no CORS preflight is involved.
// Auth is cookie-based (same as apiClient: withCredentials), so the XHR
// sends credentials too. Errors are returned as plain Errors with string
// messages (via extractErrorMessage) so toasts can never crash the app.
import { extractErrorMessage } from "@/lib/api/errorMessage";

export const SERVER_VIDEO_UPLOAD_TIMEOUT_MS = 120_000;

export function uploadVideoViaServer(
  formData: FormData,
  opts?: {
    timeoutMs?: number;
    onProgress?: (bytesTransferred: number, totalBytes: number) => void;
  }
): Promise<unknown> {
  const timeoutMs = opts?.timeoutMs ?? SERVER_VIDEO_UPLOAD_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/video-lectures/upload");
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && opts?.onProgress) {
        opts.onProgress(event.loaded, event.total);
      }
    };
    xhr.onload = () => {
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // Non-JSON body: fall through to the status message below.
      }
      if (xhr.status === 401) {
        if (typeof window !== "undefined" && !window.location.pathname.includes("/login")) {
          window.location.href = "/login";
        }
        reject(new Error("Your session has expired. Please sign in again."));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body?.data ?? body);
        return;
      }
      reject(
        new Error(
          extractErrorMessage(
            body ?? `Video upload failed (HTTP ${xhr.status}).`,
            "Video upload failed. Please try again."
          )
        )
      );
    };
    xhr.onerror = () =>
      reject(new Error("Network error — could not reach the server. Please check your connection and try again."));
    xhr.ontimeout = () =>
      reject(
        new Error(
          `Video upload timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again with a smaller file or a better connection.`
        )
      );
    xhr.send(formData);
  });
}
