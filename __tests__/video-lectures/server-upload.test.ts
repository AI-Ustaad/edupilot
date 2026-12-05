// B12 server-side video upload route tests (5 Dec 2026).
//
// POST /api/v1/video-lectures/upload takes the file bytes from the browser
// and stores them in the Vercel Blob public store via @vercel/blob put(),
// then creates the lecture record (VideoLectureService). The Firebase
// Admin SDK path is dead — the project has no Storage bucket at all
// (GCS 404, root cause 5 Dec 12:07) — so put() replaces UploadService.
// The browser-to-Storage resumable path is dead too, so this route is
// the only upload path. These tests prove validation happens BEFORE any
// storage call (no orphaned blobs), oversize and non-video files are
// rejected, and a blob failure never creates a record. The XHR helper
// tests prove progress events reach the caller and error bodies reject
// with a plain string message (never an object — the B12 toast-crash
// vector).
import { POST } from "@/app/api/v1/video-lectures/upload/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { tenantResolver } from "@/services/tenant.resolver";
import { uploadVideoViaServer } from "@/lib/storage/serverUpload";
import { logger } from "@/lib/logger/logger";

// The route calls put() at request time, so the mock factory has to exist
// before the route module loads: it stashes the spy on globalThis for
// the tests.
jest.mock("@vercel/blob", () => {
  const put = jest.fn();
  (globalThis as any).__mockBlobPut = put;
  return { put };
});
jest.mock("@/services/video-lecture.service", () => {
  const create = jest.fn();
  (globalThis as any).__mockVideoLectureCreate = create;
  return { VideoLectureService: jest.fn(() => ({ create })) };
});
jest.mock("@/lib/auth/auth-server");
jest.mock("@/services/tenant.resolver");

const mockPut: jest.Mock = (globalThis as any).__mockBlobPut;
const mockCreate: jest.Mock = (globalThis as any).__mockVideoLectureCreate;

const TENANT_ID = "tenant-1";
const BLOB_URL = "https://edupilot-videos-public.public.blob.vercel-storage.com/videos/tenant-1/123_lecture.mp4";
const CREATED_LECTURE = {
  id: "lec-1",
  title: "Test lecture",
  classGrade: "Class 1",
  subject: "English",
  videoUrl: BLOB_URL,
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
    mockPut.mockResolvedValue({ url: BLOB_URL, pathname: `videos/${TENANT_ID}/123_lecture.mp4`, contentType: "video/mp4" });
    mockCreate.mockResolvedValue(CREATED_LECTURE);
  });

  test("happy path — 201, put() with public access, creates the lecture with the blob URL", async () => {
    const { res, body } = await postUpload(makeFormData());

    expect(res.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data).toEqual(CREATED_LECTURE);
    expect(mockPut).toHaveBeenCalledTimes(1);
    const [pathname, bodyArg, options] = mockPut.mock.calls[0];
    expect(pathname).toMatch(/^videos\/tenant-1\/\d+_lecture\.mp4$/);
    expect(Buffer.isBuffer(bodyArg)).toBe(true);
    expect(options).toEqual({ access: "public", contentType: "video/mp4" });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Test lecture",
        classGrade: "Class 1",
        subject: "English",
        videoUrl: BLOB_URL,
      }),
      TENANT_ID,
      "admin-1"
    );
  });

  test("missing title → 400, no blob call", async () => {
    const { res, body } = await postUpload(makeFormData({ title: "" }));

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Title, class and subject are required");
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("missing classGrade → 400, no blob call", async () => {
    const { res } = await postUpload(makeFormData({ classGrade: "" }));

    expect(res.status).toBe(400);
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("missing subject → 400, no blob call", async () => {
    const { res } = await postUpload(makeFormData({ subject: "" }));

    expect(res.status).toBe(400);
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("no file → 400, no blob call", async () => {
    const { res, body } = await postUpload(makeFormData({ file: null }));

    expect(res.status).toBe(400);
    expect(body.message).toBe("A video file is required");
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("file over 4 MB → 400 with the size message, no blob call", async () => {
    const { res, body } = await postUpload(makeFormData({ file: makeVideoFile(5 * 1024 * 1024, "big.mp4") }));

    expect(res.status).toBe(400);
    expect(body.message).toMatch(/too large.*max 4 MB/i);
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("non-video type → 400, no blob call", async () => {
    const { res, body } = await postUpload(
      makeFormData({ file: new File([new Uint8Array(1024)], "pic.png", { type: "image/png" }) })
    );

    expect(res.status).toBe(400);
    expect(body.message).toMatch(/Invalid video type/);
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("blob failure → original error logged server-side, honest 500 error, no record created", async () => {
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => {});
    mockPut.mockRejectedValueOnce(Object.assign(new Error("blob boom"), { code: "BlobError" }));

    const { res, body } = await postUpload(makeFormData());

    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Video upload to storage failed. Please check your connection and try again.");
    expect(mockCreate).not.toHaveBeenCalled();
    // B12 diagnosability: the original error (not just the generic
    // banner) must reach the server logs, with the blob pathname.
    expect(errorSpy).toHaveBeenCalledWith(
      "[VideoUpload] Storage upload failed",
      expect.objectContaining({
        metadata: expect.objectContaining({
          pathname: expect.stringMatching(/^videos\/tenant-1\/\d+_lecture\.mp4$/),
          error: "blob boom",
          code: "BlobError",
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
