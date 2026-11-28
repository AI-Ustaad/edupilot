// lib/storage/videoStoragePath.ts
// B12 follow-up (28 Nov): deleting a video lecture removed only the
// Firestore record — the stored object stayed in the Firebase Storage
// bucket forever. Deleting must remove the object too, so the service
// needs the Storage object path back from the stored videoUrl.
//
// A stored videoUrl is one of the shapes this repo itself produces:
//   - Firebase download URL (client SDK getDownloadURL, and the
//     StorageRepository makePublic fallback):
//     https://firebasestorage.googleapis.com/v0/b/<bucket>/o/<url-encoded path>?alt=media&token=...
//   - Public / signed GCS URL (StorageRepository makePublic + getSignedUrl):
//     https://storage.googleapis.com/<bucket>/<path>[?...]
//     https://<bucket>.storage.googleapis.com/<path>[?...]
// Small files stored inline as data: URLs have no Storage object, and a
// user-supplied external URL is not ours either — both return null.
//
// Safety: the path is returned ONLY when the URL points at the given
// bucket AND under videos/<tenantId>/ — so a delete can never remove an
// object from another bucket or another tenant's folder, even if a stored
// URL was tampered with. The path is URL-decoded: getDownloadURL encodes
// it (videos%2F<tenantId>%2Ffile.mp4) but bucket.file() takes the raw path.
export function extractVideoStoragePath(
  videoUrl: string,
  bucketName: string,
  tenantId: string
): string | null {
  if (!videoUrl || typeof videoUrl !== "string") return null;
  if (!bucketName || !tenantId) return null;

  let parsed: URL;
  try {
    parsed = new URL(videoUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  const host = parsed.hostname;
  let encodedPath: string | null = null;

  if (host === "firebasestorage.googleapis.com") {
    // /v0/b/<bucket>/o/<encoded path>
    const match = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!match) return null;
    if (decodeURIComponent(match[1]) !== bucketName) return null;
    encodedPath = match[2];
  } else if (host === "storage.googleapis.com") {
    // /<bucket>/<path>
    const segments = parsed.pathname.replace(/^\/+/, "").split("/");
    if (segments.length < 2 || segments[0] !== bucketName) return null;
    encodedPath = segments.slice(1).join("/");
  } else if (host === `${bucketName}.storage.googleapis.com`) {
    encodedPath = parsed.pathname.replace(/^\/+/, "");
    if (!encodedPath) return null;
  } else {
    return null;
  }

  let objectPath: string;
  try {
    objectPath = decodeURIComponent(encodedPath);
  } catch {
    return null;
  }

  // Only objects under this tenant's video folder are ever ours.
  if (!objectPath.startsWith(`videos/${tenantId}/`)) return null;
  return objectPath;
}
