// __tests__/video-lectures/b12-followups.test.ts
// B12 follow-ups (28 Nov): three small defects left over from the B12
// rounds, all in the video-lectures area:
//   (1) Video DELETE removed only the Firestore record + audit entry —
//       the stored object stayed in the Firebase Storage bucket.
//   (2) Video GET ignored the class/subject filter params the page sends.
//   (3) The unsafe err?.response?.data?.error toast chain (the one that
//       crashed the whole app to the "Critical System Error" page in B12
//       round 1) still existed in useTimetable, the admin syllabus page
//       and the AI exam-questions page.
//
// The per-file firebase-admin mock below keeps the repo's Firestore test
// factory (the service's eventBus.publish touches it) and adds a bucket
// mock so StorageRepository.deleteStoredVideo can be tested.
jest.mock("@/lib/firebase-admin", () => {
  const { createFirestoreTestFactory } = require("@/__tests__/utils/firestore-mock");
  const base = createFirestoreTestFactory();
  const mockDelete = jest.fn();
  const mockFile = jest.fn(() => ({ delete: mockDelete }));
  (globalThis as any).__b12fuStorageMocks = { mockDelete, mockFile };
  return {
    ...base,
    adminStorage: {
      bucket: jest.fn(() => ({
        name: "edupilot-d262f.appspot.com",
        file: mockFile,
      })),
    },
  };
});

import * as fs from "fs";
import * as path from "path";
import { extractVideoStoragePath } from "@/lib/storage/videoStoragePath";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { VideoLectureService } from "@/services/video-lecture.service";
import { StorageRepository } from "@/repositories/storage.repository";

const BUCKET = "edupilot-d262f.appspot.com";
const TENANT = "tenant_ghs_sahiwal";

describe("B12 follow-up (1): extractVideoStoragePath", () => {
  it("extracts the path from a Firebase download URL", () => {
    expect(
      extractVideoStoragePath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2F${TENANT}%2F123_lecture.mp4?alt=media&token=abc`,
        BUCKET,
        TENANT
      )
    ).toBe(`videos/${TENANT}/123_lecture.mp4`);
  });

  it("extracts the path from a public GCS URL", () => {
    expect(
      extractVideoStoragePath(
        `https://storage.googleapis.com/${BUCKET}/videos/${TENANT}/123_lecture.mp4`,
        BUCKET,
        TENANT
      )
    ).toBe(`videos/${TENANT}/123_lecture.mp4`);
  });

  it("extracts the path from a signed GCS URL (query string stripped)", () => {
    expect(
      extractVideoStoragePath(
        `https://storage.googleapis.com/${BUCKET}/videos/${TENANT}/123_lecture.mp4?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Credential=x`,
        BUCKET,
        TENANT
      )
    ).toBe(`videos/${TENANT}/123_lecture.mp4`);
  });

  it("extracts the path from a virtual-hosted GCS URL", () => {
    expect(
      extractVideoStoragePath(
        `https://${BUCKET}.storage.googleapis.com/videos/${TENANT}/123_lecture.mp4`,
        BUCKET,
        TENANT
      )
    ).toBe(`videos/${TENANT}/123_lecture.mp4`);
  });

  it("returns null for a data: URL (small inline file, no Storage object)", () => {
    expect(extractVideoStoragePath("data:video/mp4;base64,AAAA", BUCKET, TENANT)).toBeNull();
  });

  it("returns null for an external URL", () => {
    expect(extractVideoStoragePath("https://example.com/math.mp4", BUCKET, TENANT)).toBeNull();
  });

  it("returns null for a URL in another bucket", () => {
    expect(
      extractVideoStoragePath(
        `https://firebasestorage.googleapis.com/v0/b/other-bucket.appspot.com/o/videos%2F${TENANT}%2F123.mp4?alt=media&token=abc`,
        BUCKET,
        TENANT
      )
    ).toBeNull();
  });

  it("returns null for an object outside this tenant's videos folder", () => {
    expect(
      extractVideoStoragePath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2Fother-tenant%2F123.mp4?alt=media&token=abc`,
        BUCKET,
        TENANT
      )
    ).toBeNull();
    expect(
      extractVideoStoragePath(
        `https://storage.googleapis.com/${BUCKET}/uploads/${TENANT}/123.mp4`,
        BUCKET,
        TENANT
      )
    ).toBeNull();
  });

  it("returns null for empty or malformed URLs", () => {
    expect(extractVideoStoragePath("", BUCKET, TENANT)).toBeNull();
    expect(extractVideoStoragePath("not a url", BUCKET, TENANT)).toBeNull();
    expect(extractVideoStoragePath("ftp://example.com/videos/x.mp4", BUCKET, TENANT)).toBeNull();
  });
});

describe("B12 follow-up (1): StorageRepository.deleteStoredVideo", () => {
  const { mockDelete, mockFile } = (globalThis as any).__b12fuStorageMocks as {
    mockDelete: jest.Mock;
    mockFile: jest.Mock;
  };

  beforeEach(() => {
    mockDelete.mockClear();
    mockFile.mockClear();
    mockDelete.mockResolvedValue(undefined);
  });

  it("deletes the object for a Firebase download URL and returns true", async () => {
    const repo = new StorageRepository();
    const removed = await repo.deleteStoredVideo(
      `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2F${TENANT}%2F123_lecture.mp4?alt=media&token=abc`,
      TENANT
    );
    expect(removed).toBe(true);
    expect(mockFile).toHaveBeenCalledWith(`videos/${TENANT}/123_lecture.mp4`);
    expect(mockDelete).toHaveBeenCalled();
  });

  it("deletes the object for a public GCS URL", async () => {
    const repo = new StorageRepository();
    const removed = await repo.deleteStoredVideo(
      `https://storage.googleapis.com/${BUCKET}/videos/${TENANT}/123_lecture.mp4`,
      TENANT
    );
    expect(removed).toBe(true);
    expect(mockFile).toHaveBeenCalledWith(`videos/${TENANT}/123_lecture.mp4`);
  });

  it("returns false without touching Storage for a data: URL", async () => {
    const repo = new StorageRepository();
    await expect(repo.deleteStoredVideo("data:video/mp4;base64,AAAA", TENANT)).resolves.toBe(false);
    expect(mockFile).not.toHaveBeenCalled();
  });

  it("returns false without touching Storage for an external URL", async () => {
    const repo = new StorageRepository();
    await expect(repo.deleteStoredVideo("https://example.com/math.mp4", TENANT)).resolves.toBe(false);
    expect(mockFile).not.toHaveBeenCalled();
  });

  it("returns false (does not throw) when the object is already gone (404)", async () => {
    mockDelete.mockRejectedValueOnce({ code: 404, message: "No such object" });
    const repo = new StorageRepository();
    await expect(
      repo.deleteStoredVideo(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2F${TENANT}%2F123.mp4?alt=media&token=abc`,
        TENANT
      )
    ).resolves.toBe(false);
  });

  it("throws on a real Storage failure so the delete fails honestly", async () => {
    mockDelete.mockRejectedValueOnce({ code: 403, message: "Permission denied" });
    const repo = new StorageRepository();
    await expect(
      repo.deleteStoredVideo(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2F${TENANT}%2F123.mp4?alt=media&token=abc`,
        TENANT
      )
    ).rejects.toMatchObject({ code: 403 });
  });
});

describe("B12 follow-up (1): VideoLectureService.delete removes the stored object", () => {
  const tenantId = TENANT;
  const userId = "user_admin_01";
  const firebaseUrl = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/videos%2F${tenantId}%2F123_lecture.mp4?alt=media&token=abc`;

  function makeService(record: any, storage: any) {
    const mockRepo = {
      create: jest.fn(),
      findById: jest.fn().mockResolvedValue(record),
      findAll: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    const service = new VideoLectureService(mockRepo as any, storage as any);
    const auditSpy = jest.spyOn((service as any).audit, "log").mockResolvedValue(undefined);
    return { service, mockRepo, auditSpy };
  }

  it("removes the stored object BEFORE the record, then audits", async () => {
    const order: string[] = [];
    const mockStorage = {
      deleteStoredVideo: jest.fn(async () => {
        order.push("storage");
        return true;
      }),
    };
    const { service, mockRepo, auditSpy } = makeService(
      { id: "video-123", title: "Lecture", classGrade: "Class 1", subject: "English", videoUrl: firebaseUrl, tenantId },
      mockStorage
    );
    mockRepo.delete.mockImplementation(async () => {
      order.push("record");
    });

    await service.delete("video-123", tenantId, userId);

    expect(mockStorage.deleteStoredVideo).toHaveBeenCalledWith(firebaseUrl, tenantId);
    expect(order).toEqual(["storage", "record"]);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "video.deleted", entityId: "video-123" })
    );
  });

  it("fails honestly and keeps the record when the stored object cannot be removed", async () => {
    const mockStorage = {
      deleteStoredVideo: jest.fn().mockRejectedValue(new Error("Permission denied")),
    };
    const { service, mockRepo, auditSpy } = makeService(
      { id: "video-123", title: "Lecture", classGrade: "Class 1", subject: "English", videoUrl: firebaseUrl, tenantId },
      mockStorage
    );

    await expect(service.delete("video-123", tenantId, userId)).rejects.toThrow(
      "Failed to delete the stored video file"
    );
    expect(mockRepo.delete).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("still deletes the record for a data: URL (nothing stored to remove)", async () => {
    const mockStorage = { deleteStoredVideo: jest.fn().mockResolvedValue(false) };
    const { service, mockRepo, auditSpy } = makeService(
      { id: "video-123", title: "Lecture", classGrade: "Class 1", subject: "English", videoUrl: "data:video/mp4;base64,AAAA", tenantId },
      mockStorage
    );

    await service.delete("video-123", tenantId, userId);

    expect(mockStorage.deleteStoredVideo).toHaveBeenCalledWith("data:video/mp4;base64,AAAA", tenantId);
    expect(mockRepo.delete).toHaveBeenCalledWith("video-123", tenantId);
    expect(auditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "video.deleted" }));
  });

  it("keeps the old no-op for a missing record (no storage call)", async () => {
    const mockStorage = { deleteStoredVideo: jest.fn() };
    const { service, mockRepo } = makeService(null, mockStorage);

    await service.delete("missing-id", tenantId, userId);

    expect(mockStorage.deleteStoredVideo).not.toHaveBeenCalled();
    expect(mockRepo.delete).toHaveBeenCalledWith("missing-id", tenantId);
  });
});

describe("B12 follow-up (2): VideoLectureService.listAll honours class/subject filters", () => {
  const tenantId = TENANT;
  const records = [
    { id: "v1", title: "A", classGrade: "Class 1", subject: "English", videoUrl: "https://example.com/a.mp4", tenantId },
    { id: "v2", title: "B", classGrade: "1", subject: "English", videoUrl: "https://example.com/b.mp4", tenantId },
    { id: "v3", title: "C", classGrade: "Class 2", subject: "Mathematics", videoUrl: "https://example.com/c.mp4", tenantId },
    { id: "v4", title: "D", classGrade: "Class 1", subject: "Urdu", videoUrl: "https://example.com/d.mp4", tenantId },
  ];

  function makeService() {
    const mockRepo = {
      create: jest.fn(),
      findById: jest.fn(),
      findAll: jest.fn().mockResolvedValue(records),
      delete: jest.fn(),
    };
    return new VideoLectureService(mockRepo as any, { deleteStoredVideo: jest.fn() } as any);
  }

  it("returns everything with no filters", async () => {
    expect((await makeService().listAll(tenantId)).map((r) => r.id)).toEqual(["v1", "v2", "v3", "v4"]);
  });

  it("filters by class, matching a stored '1' against a 'Class 1' filter", async () => {
    const out = await makeService().listAll(tenantId, { classGrade: "Class 1" });
    expect(out.map((r) => r.id)).toEqual(["v1", "v2", "v4"]);
  });

  it("filters by subject, case-insensitively", async () => {
    const out = await makeService().listAll(tenantId, { subject: "english" });
    expect(out.map((r) => r.id)).toEqual(["v1", "v2"]);
  });

  it("combines class and subject filters", async () => {
    const out = await makeService().listAll(tenantId, { classGrade: "Class 1", subject: "Urdu" });
    expect(out.map((r) => r.id)).toEqual(["v4"]);
  });

  it("treats empty-string filters as no filter", async () => {
    const out = await makeService().listAll(tenantId, { classGrade: "", subject: "" });
    expect(out.map((r) => r.id)).toEqual(["v1", "v2", "v3", "v4"]);
  });
});

describe("B12 follow-up (3): error toasts can never carry an object", () => {
  const root = path.join(__dirname, "..", "..");
  const sites = [
    "hooks/useTimetable.ts",
    "app/(protected)/admin/syllabus/page.tsx",
    "app/(protected)/ai-exam-questions/page.tsx",
  ];

  it.each(sites)("%s routes errors through extractErrorMessage", (rel) => {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    expect(src).toContain("extractErrorMessage");
    expect(src).not.toContain("response?.data?.error");
    expect(src).not.toContain("response?.data?.message");
    expect(src).not.toContain("response.data.error");
  });

  it("extractErrorMessage turns a Vercel platform error body into a string", () => {
    const platformError = {
      response: { data: { error: { code: "413", message: "FUNCTION_PAYLOAD_TOO_LARGE" } } },
    };
    const msg = extractErrorMessage(platformError, "Failed.");
    expect(typeof msg).toBe("string");
    expect(msg).toBe("FUNCTION_PAYLOAD_TOO_LARGE");
  });
});
