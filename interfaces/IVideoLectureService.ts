// interfaces/IVideoLectureService.ts
import type { VideoLecture } from "@/types/video-lecture";

/** Optional list filters, as sent by the Video Library page. Empty or
 *  absent means no filter on that field. */
export interface VideoLectureFilters {
  classGrade?: string;
  subject?: string;
}

export interface IVideoLectureService {
  create(data: unknown, tenantId: string, userId: string): Promise<VideoLecture>;
  listAll(tenantId: string, filters?: VideoLectureFilters): Promise<VideoLecture[]>;
  getById(id: string, tenantId: string): Promise<VideoLecture | null>;
  update(id: string, data: unknown, tenantId: string, userId?: string): Promise<VideoLecture>;
  delete(id: string, tenantId: string, userId?: string): Promise<void>;
}
