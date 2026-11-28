import { VideoLectureRepository } from "@/repositories/video-lecture.repository";
import { StorageRepository } from "@/repositories/storage.repository";
import type { IStorageRepository } from "@/interfaces/IStorageRepository";
import { VideoLecture } from "@/types/video-lecture";
import { createVideoLectureSchema, updateVideoLectureSchema } from "@/lib/validation";
import { AuditService } from "./AuditService";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { invalidateCache } from "@/lib/cache";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";
import { ZodError } from "zod";
import type { IVideoLectureService, VideoLectureFilters } from "@/interfaces/IVideoLectureService";

export class VideoLectureService implements IVideoLectureService {
  private audit = new AuditService();

  constructor(
    private repo: VideoLectureRepository = new VideoLectureRepository(),
    private storageRepo: IStorageRepository = new StorageRepository()
  ) {}

  async create(data: unknown, tenantId: string, userId: string): Promise<VideoLecture> {
    let validated;
    try {
      validated = createVideoLectureSchema.parse(data);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new Error(`Validation failed: ${error.errors.map(e => e.message).join(', ')}`);
      }
      throw error;
    }

    const createData = {
      ...validated,
      tenantId,
      createdBy: userId,
    } as Omit<VideoLecture, "id" | "createdAt" | "updatedAt">;

    const id = await this.repo.create(createData, tenantId);
    const record = await this.repo.findById(id, tenantId);
    if (!record) throw new Error("Video lecture not found after creation");

    await this.audit.log({ action: "video.created", userId, tenantId, entityId: id, entityType: "video", metadata: { title: validated.title } });
    await invalidateCache(`videos:${tenantId}`);
    await eventBus.publish(EVENTS.VIDEO_CREATED, { tenantId, videoId: id, title: validated.title, createdBy: userId }, tenantId);

    return record as VideoLecture;
  }

  async listAll(tenantId: string, filters?: VideoLectureFilters): Promise<VideoLecture[]> {
    const all = (await this.repo.findAll(tenantId)) as VideoLecture[];
    // B12 follow-up: the GET route ignored the class/subject filters the
    // page sends, so the list never narrowed. Filter here in JS over the
    // tenant-only read (no composite index needed — the B27 lesson):
    // class is compared through formatClassLabel so a stored "1" matches
    // a "Class 1" filter, subject is a case-insensitive exact match.
    const classGrade = filters?.classGrade?.trim();
    const subject = filters?.subject?.trim();
    if (!classGrade && !subject) return all;
    return all.filter((lecture) => {
      const classOk =
        !classGrade || formatClassLabel(lecture.classGrade) === formatClassLabel(classGrade);
      const subjectOk =
        !subject || (lecture.subject ?? "").trim().toLowerCase() === subject.toLowerCase();
      return classOk && subjectOk;
    });
  }

  async getById(id: string, tenantId: string): Promise<VideoLecture | null> {
    return this.repo.findById(id, tenantId);
  }

  async update(id: string, data: unknown, tenantId: string, userId?: string): Promise<VideoLecture> {
    let validated;
    try {
      validated = updateVideoLectureSchema.parse(data);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new Error(`Validation failed: ${error.errors.map(e => e.message).join(', ')}`);
      }
      throw error;
    }
    await this.repo.update(id, validated, tenantId);
    const updated = await this.repo.findById(id, tenantId);
    if (!updated) throw new Error("Video lecture not found after update");

    await this.audit.log({ action: "video.updated", userId: userId || "system", tenantId, entityId: id, entityType: "video", metadata: { updates: validated } });
    await invalidateCache(`videos:${tenantId}`);
    await eventBus.publish(EVENTS.VIDEO_UPDATED, { tenantId, videoId: id, updates: validated, updatedBy: userId }, tenantId);

    return updated as VideoLecture;
  }

  async delete(id: string, tenantId: string, userId?: string): Promise<void> {
    // B12 follow-up: deleting a lecture used to remove only the Firestore
    // record — the stored object stayed in the bucket forever. Storage
    // first, then the record: if the object cannot be removed the delete
    // fails honestly and nothing is half-deleted (the record stays, the
    // user can retry). A URL that is not a Storage object (data: URL,
    // external URL) has nothing to remove and never blocks the delete;
    // a missing record keeps the old no-op behaviour.
    const record = await this.repo.findById(id, tenantId);
    if (record?.videoUrl) {
      try {
        await this.storageRepo.deleteStoredVideo(record.videoUrl, tenantId);
      } catch (error) {
        throw new Error(
          `Failed to delete the stored video file: ${extractErrorMessage(error)}`
        );
      }
    }

    await this.repo.delete(id, tenantId);

    await this.audit.log({ action: "video.deleted", userId: userId || "system", tenantId, entityId: id, entityType: "video" });
    await invalidateCache(`videos:${tenantId}`);
    await eventBus.publish(EVENTS.VIDEO_DELETED, { tenantId, videoId: id, deletedBy: userId }, tenantId);
  }
}
