// repositories/storage.repository.ts
import { randomUUID } from "crypto";
import { adminStorage } from "@/lib/firebase-admin";
import type { IStorageRepository } from "@/interfaces/IStorageRepository";
import { logger } from "@/lib/logger/logger";
import { extractVideoStoragePath } from "@/lib/storage/videoStoragePath";

/** @google-cloud/storage reports a missing object as an ApiError with a
 *  numeric 404 code. A missing object IS the desired end state of a
 *  delete, so it must never fail the delete — only real failures do. */
function isNotFoundStorageError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return code === 404 || code === "404";
}

export class StorageRepository implements IStorageRepository {
  async uploadFile(
    buffer: Buffer,
    fileName: string,
    contentType: string,
    folder?: string,
    makePublic = false
  ): Promise<string> {
    const bucket = adminStorage.bucket();
    const fileRef = bucket.file(folder ? `${folder}/${fileName}` : fileName);
    try {
      await fileRef.save(buffer, { contentType });
    } catch (error: any) {
      // B12 diagnosability (5 Dec 2026): save() failures were silent —
      // the only call in the upload chain that writes bytes, and its
      // error was logged nowhere. Log the bucket + the original error,
      // then rethrow the original error so the caller's log still sees
      // the real code/message.
      logger.error("[StorageRepository] Failed to save file to storage", {
        metadata: { bucket: bucket.name, fileName: fileRef.name, error: error?.message, code: error?.code },
      });
      throw error;
    }

    if (makePublic) {
      try {
        await fileRef.makePublic();
        return `https://storage.googleapis.com/${bucket.name}/${fileRef.name}`;
      } catch (error: any) {
        // B12: Firebase Storage buckets created with uniform bucket-level
        // access (the Firebase default) reject object-level ACLs, so
        // makePublic() fails even though the object was stored. Fall back
        // to a Firebase download-token URL: it serves the stored object
        // without ACLs and never expires. Never fabricate a URL for an
        // object that was not stored, and never swallow a real storage
        // failure — if the token cannot be attached either, throw.
        try {
          const token = randomUUID();
          await fileRef.setMetadata({
            metadata: { firebaseStorageDownloadTokens: token },
          });
          return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(fileRef.name)}?alt=media&token=${token}`;
        } catch (fallbackError: any) {
          logger.error("[StorageRepository] Failed to make file public", {
            metadata: { fileName: fileRef.name, error: error?.message, fallbackError: fallbackError?.message },
          });
          throw new Error(`Failed to make file public: ${error?.message || "Unknown error"}`);
        }
      }
    }

    try {
      const [signedUrl] = await fileRef.getSignedUrl({
        action: "read",
        expires: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
      });
      return signedUrl;
    } catch (error: any) {
      logger.error("[StorageRepository] Failed to generate signed URL for private file", {
        metadata: { fileName: fileRef.name, error: error?.message },
      });
      throw new Error(
        `Failed to generate secure signed URL for private file: ${error?.message || "Unknown error"}`
      );
    }
  }

  async deleteFile(fileUrl: string): Promise<void> {
    const bucket = adminStorage.bucket();
    const fileRef = bucket.file(fileUrl);
    await fileRef.delete();
  }

  /**
   * B12 follow-up (28 Nov): deleting a video lecture must remove the
   * stored object, not just the Firestore record. Returns true when an
   * object was actually removed, false when the URL references no object
   * in this bucket (data: URL for a small inline file, external URL, or
   * an object that is already gone). Throws on a real failure
   * (permissions, network) so the caller can fail honestly instead of
   * silently leaving the object behind.
   */
  async deleteStoredVideo(videoUrl: string, tenantId: string): Promise<boolean> {
    if (!videoUrl || typeof videoUrl !== "string") return false;

    let parsed: URL;
    try {
      parsed = new URL(videoUrl);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname;
    const isStorageHost =
      host === "firebasestorage.googleapis.com" ||
      host === "storage.googleapis.com" ||
      host.endsWith(".storage.googleapis.com");
    if (!isStorageHost) return false;

    const bucket = adminStorage.bucket();
    const objectPath = extractVideoStoragePath(videoUrl, bucket.name, tenantId);
    if (!objectPath) return false;

    try {
      await this.deleteFile(objectPath);
      return true;
    } catch (error) {
      if (isNotFoundStorageError(error)) return false;
      throw error;
    }
  }
}
