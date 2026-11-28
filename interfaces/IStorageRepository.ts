// interfaces/IStorageRepository.ts
export interface IStorageRepository {
  uploadFile(buffer: Buffer, fileName: string, contentType: string, folder?: string, makePublic?: boolean): Promise<string>;
  deleteFile(fileUrl: string): Promise<void>;
  /**
   * Remove the Storage object a stored video URL points at. Returns true
   * when an object was actually removed, false when the URL references no
   * object in this bucket (data: URL, external URL, already gone).
   * Throws on a real failure (permissions, network) so the caller can
   * fail honestly instead of silently leaving the object behind.
   */
  deleteStoredVideo(videoUrl: string, tenantId: string): Promise<boolean>;
}
