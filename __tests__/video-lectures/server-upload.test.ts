// B12 server-side video upload route tests (5 Dec 2026).
//
// POST /api/v1/video-lectures/upload takes the file bytes from the browser
// and stores them with the Firebase Admin SDK (UploadService), then creates
// the lecture record (VideoLectureService). The browser-to-Storage resumable
// path is dead, so this route is the only upload path. These tests prove
// validation happens BEFORE any storage call (no orphaned objects),
// oversize and non-video files are rejected, and a storage failure never
// creates a record. The XHR helper tests prove progress events reach the
// caller and error bodies reject with a plain string message (never an
// object — the B12 toast-crash vector).
import { POST } from "@/app/api/v1/video-lectures/upload/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { tenantResolver } from "@/services/tenant.resolver";
import { uploadVideoViaServer } from "@/lib/storage/serverUpload";
import { logger } from "@/lib/logger/logger";
import { serverEnv } from "@/lib/env.server";

// The route instantiates the services at call time, so the mock factories
// have to exist before the route module loads: they stash the spies on
// globalThis for the tests.
jest.mock("@/services/upload.service", () => {
  const uploadFile = jest.fn();
  (globalThis as any).__mockUploadFile = uploadFile;
  return { UploadService: jest.fn(() => ({ uploadFile })) };
});
jest.mock("@/services/video-lecture.service", () => {
  const create = jest.fn();
  (globalThis as any).__mockVideoLectureCreate = create;
  return { VideoLectureService: jest.fn(() => ({ create })) };
});
jest.mock("@/lib/auth/auth-server");
jest.mock("@/services/tenant.resolver");

const mockUploadFile: jest.Mock = (globalThis as any).__mockUploadFile;
const mockCreate: jest.Mock = (globalThis as any).__mockVideoLectureCreate;

const TENANT_ID = "tenant-1";
const CREATED_LECTURE = {
  id: "lec-1",
  title: "Test lecture",
  classGrade: "Class 1",
  subject: "English",
  videoUrl: "https://firebasestorage.googleapis.com/v0/b/bucket/o/videos%2Ftenant-1%2F123_lecture.mp4?alt=media&token=abc",
};

function makeVideoFile(bytes = 100 * 1024, name = "lecture.mp4", type = "video/mp4"): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function makeFormData(overrides: {
  title?: string | null;
  classGrade?: string | null;
  subject?: string | null;
  description?: string | null;
  file?: File | null;
} = {}): FormData {
  const formData = new FormData();
  if (overrides.title !== null) formData.set("title", overrides.title ?? "Test lecture");
  if (overrides.description !== null) formData.set("description", overrides.description ?? "");
  if (overrides.classGrade !== null) formData.set("classGrade", overrides.classGrade ?? "Class 1");
  if (overrides.subject !== null) formData.set("subject", overrides.subject ?? "English");
  if (overrides.file !== null) formData.set("file", overrides.file ?? makeVideoFile());
  return formData;
}

async function postUpload(formData: FormData) {
  const req = new Request("http://localhost/api/v1/video-lectures/upload", {
    method: "POST",
    body: formData,
  });
  const res = await POST(req as any, {} as any);
  const body = await res.json();
  return { res, body };
}

describe("POST /api/v1/video-lectures/upload — server-side upload", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "admin-1",
      email: "admin@example.com",
      role: "admin",
      tenantId: TENANT_ID,
    });
    (tenantResolver.resolve as jest.Mock).mockResolvedValue({
      tenantId: TENANT_ID,
      source: "user",
    });
    mockUploadFile.mockResolvedValue(CREATED_LECTURE.videoUrl);
    mockCreate.mockResolvedValue(CREATED_LECTURE);
  });

  test("happy path — 201, uploads with makePublic=true, creates the lecture", async () => {
    const { res, body } = await postUpload(makeFormData());

    expect(res.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data).toEqual(CREATED_LECTURE);
    expect(mockUploadFile).toHaveBeenCalledTimes(1);
    const [buffer, name, contentType, folder, makePublic] = mockUploadFile.mock.calls[0];
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(name).toMatch(/^\d+_lecture\.mp4$/);
    expect(contentType).toBe("video/mp4");
    expect(folder).toBe(`videos/${TENANT_ID}`);
    expect(makePublic).toBe(true);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Test lecture",
        classGrade: "Class 1",
        subject: "English",
        videoUrl: CREATED_LECTURE.videoUrl,
      }),
      TENANT_ID,
      "admin-1"
    );
  });

  test("missing title → 400, no storage call", async () => {
    const { res, body } = await postUpload(makeFormData({ title: "" }));

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Title, class and subject are required");
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("missing classGrade → 400, no storage call", async () => {
    const { res } = await postUpload(makeFormData({ classGrade: "" }));

    expect(res.status).toBe(400);
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("missing subject → 400, no storage call", async () => {
    const { res } = await postUpload(makeFormData({ subject: "" }));

    expect(res.status).toBe(400);
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("no file → 400, no storage call", async () => {
    const { res, body } = await postUpload(makeFormData({ file: null }));

    expect(res.status).toBe(400);
    expect(body.message).toBe("A video file is required");
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("file over 4 MB → 400 with the size message, no storage call", async () => {
    const { res, body } = await postUpload(makeFormData({ file: makeVideoFile(5 * 1024 * 1024, "big.mp4") }));

    expect(res.status).toBe(400);
    expect(body.message).toMatch(/too large.*max 4 MB/i);
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("non-video type → 400, no storage call", async () => {
    const { res, body } = await postUpload(
      makeFormData({ file: new File([new Uint8Array(1024)], "pic.png", { type: "image/png" }) })
    );

    expect(res.status).toBe(400);
    expect(body.message).toMatch(/Invalid video type/);
    expect(mockUploadFile).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("storage failure → original error logged server-side, honest 500 error, no record created", async () => {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => {});
    mockUploadFile.mockRejectedValueOnce(Object.assign(new Error("storage boom"), { code: 404 }));

    const { res, body } = await postUpload(makeFormData());

    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Video upload to storage failed. Please check your connection and try again.");
    expect(mockCreate).not.toHaveBeenCalled();
    // B12 diagnosability: the original error (not just the generic
    // banner) must reach the server logs, with the bucket targeted.
    expect(errorSpy).toHaveBeenCalledWith(
      "[VideoUpload] Storage upload failed",
      expect.objectContaining({
        metadata: expect.objectContaining({
          bucket: serverEnv.storageBucket,
          error: "storage boom",
          code: 404,
        }),
      })
    );
    errorSpy.mockRestore();
  });
});

describe("uploadVideoViaServer — XHR helper", () => {
  const RealXHR = globalThis.XMLHttpRequest;
  let lastXhr: any;

  class FakeXHR {
    upload: Record<string, unknown> = {};
    withCredentials = false;
    timeout = 0;
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    sentBody: unknown = null;

    constructor() {
      lastXhr = this;
    }
    open(_method: string, _url: string) {}
    send(body: unknown) {
      this.sentBody = body;
    }
  }

  beforeEach(() => {
    (globalThis as any).XMLHttpRequest = FakeXHR;
  });

  afterEach(() => {
    (globalThis as any).XMLHttpRequest = RealXHR;
  });

  test("upload-progress event calls onProgress(loaded, total)", async () => {
    const onProgress = jest.fn();
    const promise = uploadVideoViaServer(new FormData(), { onProgress });

    (lastXhr.upload as any).onprogress({ lengthComputable: true, loaded: 512, total: 1024 });
    lastXhr.status = 201;
    lastXhr.responseText = JSON.stringify({ success: true, data: { id: "lec-1" } });
    lastXhr.onload();

    await expect(promise).resolves.toEqual({ id: "lec-1" });
    expect(onProgress).toHaveBeenCalledWith(512, 1024);
  });

  test("a 400 JSON body rejects with exactly that message string", async () => {
    const promise = uploadVideoViaServer(new FormData());

    lastXhr.status = 400;
    lastXhr.responseText = JSON.stringify({ success: false, message: "Title, class and subject are required" });
    lastXhr.onload();

    let caught: unknown;
    try {
      await promise;
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe("Title, class and subject are required");
    expect(typeof (caught as Error).message).toBe("string");
  });
});
