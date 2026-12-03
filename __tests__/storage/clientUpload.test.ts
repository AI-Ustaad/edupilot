// __tests__/storage/clientUpload.test.ts
// B12 rework (27 Nov audit): the video upload went through the serverless
// function as multipart, so a 4.6 MB file hit Vercel's 4.5 MB request-body
// cap (413) and the platform's structured error body crashed the app via
// the toast. The bytes must now go straight from the browser to Firebase
// Storage with the client SDK. These tests pin that path: the helper must
// upload to videos/<tenantId>/... with the file's content type and return
// the download URL — and a storage failure must reject with a real Error
// carrying a string message (never a raw object for a toast to choke on).
//
// B12 ROUND 2 (28 Nov live verification): the round-1 fix stopped the
// crash, but the upload HUNG on "Uploading..." — no toast, no error, no
// video. The round-1 code awaited the UploadTask with no bound, and the
// task's promise only settles on a network-driven state transition, so a
// stalled request (or a 5xx retry loop with backoff up to 10 min) left the
// mutation pending forever. These tests pin the round-2 guarantee: the
// helper settles the task explicitly through its state_changed observer,
// races each Storage phase against a 120s timeout (cancelling the task on
// timeout), and maps Storage errors — above all storage/unauthorized,
// which names the Firebase Storage rule that must be fixed — to clear
// string messages. A hang with no feedback must never happen again.
//
// B12 ROUND 4 (28 Nov live verification, 23:54 PKT): the round-3 code ran
// in production and the upload STILL stalled at 0% for the full 120s.
// Verified against the installed Firebase SDK source: the stall happens
// inside the SDK's resumable-upload session creation — the SDK's XHR has
// no timeout and network-level failures are retried silently for up to 10
// min — while an HTTP 4xx (403 rules, 404 bucket) fails FAST. So a stall
// is a network-reachability failure, never a rules denial. These tests
// pin the round-4 guarantees: the timeout message tells the truth (never
// blames the Storage rules), and the upload phase retries ONCE with a
// fresh task after a timeout — a transient stall then succeeds. Only a
// timeout is retried; real Storage errors fail immediately, never retried.
//
// B12 ROUND 5 (3 Dec 2026): the stall reproduced again (3 Dec, two
// attempts, 0% for 60–90s, no error) and 120s is far too slow for a
// 132 KB file. Most likely cause: the Storage bucket has no CORS
// configuration for the Vercel origin (see storage/cors.json — no cors
// file existed in the repo). These tests pin the round-5 guarantees: a
// NO-PROGRESS WATCHDOG — no bytes transferred within 30s of an attempt
// starting cancels the task and rejects with an honest error naming CORS
// as the likely cause; any progress disarms the watchdog for that
// attempt; a watchdog trip is a timeout, so it gets the one retry.
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { uploadVideoToStorage } from "@/lib/storage/clientUpload";

jest.mock("firebase/storage", () => ({
  ref: jest.fn(),
  uploadBytesResumable: jest.fn(),
  getDownloadURL: jest.fn(),
}));

jest.mock("@/lib/firebase", () => ({
  storage: { __mockStorage: true },
}));

const mockRef = ref as jest.Mock;
const mockUpload = uploadBytesResumable as jest.Mock;
const mockGetUrl = getDownloadURL as jest.Mock;

type TaskCallbacks = {
  next?: (snapshot: { bytesTransferred: number; totalBytes: number }) => void;
  error?: (err: unknown) => void;
  complete?: () => void;
};

function makeFakeTask() {
  const callbacks: TaskCallbacks = {};
  const cancel = jest.fn();
  const on = jest.fn(
    (
      _event: string,
      next: ((snapshot: { bytesTransferred: number; totalBytes: number }) => void) | null,
      errorCb: (err: unknown) => void,
      completeCb: () => void
    ) => {
      callbacks.next = next ?? undefined;
      callbacks.error = errorCb;
      callbacks.complete = completeCb;
      return jest.fn(); // unsubscribe
    }
  );
  return { task: { on, cancel }, callbacks };
}

describe("uploadVideoToStorage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRef.mockImplementation((_storage: unknown, path: string) => ({ path }));
    mockGetUrl.mockResolvedValue(
      "https://firebasestorage.googleapis.com/v0/b/edupilot-d262f.appspot.com/o/videos%2Ftenant1%2F123_test.mp4?alt=media&token=tok"
    );
  });

  function mockTaskCompleting() {
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      // Complete on the next tick, like a real finished upload.
      queueMicrotask(() => callbacks.complete?.());
      return task;
    });
    return { task, callbacks };
  }

  it("uploads the file to videos/<tenantId>/ and returns the download URL", async () => {
    mockTaskCompleting();
    const file = new File(["fake-video-bytes"], "test lecture.mp4", { type: "video/mp4" });
    const url = await uploadVideoToStorage(file, "tenant1");

    expect(mockRef).toHaveBeenCalledWith(
      expect.objectContaining({ __mockStorage: true }),
      expect.stringMatching(/^videos\/tenant1\/\d+_test_lecture\.mp4$/)
    );
    expect(mockUpload).toHaveBeenCalledWith(
      expect.objectContaining({ path: expect.stringContaining("videos/tenant1/") }),
      file,
      { contentType: "video/mp4" }
    );
    expect(mockGetUrl).toHaveBeenCalled();
    expect(url).toContain("firebasestorage.googleapis.com");
  });

  it("sanitizes unsafe characters out of the file name", async () => {
    mockTaskCompleting();
    const file = new File(["x"], "my lecture (final) #2.mp4", { type: "video/mp4" });
    await uploadVideoToStorage(file, "tenant1");
    const path = (mockRef.mock.calls[0] as any[])[1] as string;
    expect(path).toMatch(/^videos\/tenant1\/\d+_my_lecture__final___2\.mp4$/);
  });

  it("rejects with a clear Storage-rules message when storage refuses the write", async () => {
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() =>
        callbacks.error?.({
          code: "storage/unauthorized",
          message: "User does not have permission to access 'videos/tenant1/123_test.mp4'.",
        })
      );
      return task;
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(uploadVideoToStorage(file, "tenant1")).rejects.toThrow(
      /storage\/unauthorized.*Storage rules/i
    );
    await expect(uploadVideoToStorage(file, "tenant1")).rejects.toThrow(Error);
  });

  it("rejects with the Storage error message for other failures", async () => {
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() => callbacks.error?.(new Error("storage/unknown: Something broke.")));
      return task;
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(uploadVideoToStorage(file, "tenant1")).rejects.toThrow(
      "storage/unknown: Something broke."
    );
  });

  it("fails honestly instead of hanging when the upload never settles", async () => {
    // Round-2 regression: the task's observer callbacks are never invoked
    // (stalled request / endless retry loop). The helper must reject with
    // a timeout error and cancel the task — never leave the caller pending.
    // Round 4: the helper retries once on timeout, so the rejection comes
    // from the second attempt; retryDelayMs: 0 keeps this test fast.
    const { task } = makeFakeTask();
    mockUpload.mockReturnValue(task);
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(
      uploadVideoToStorage(file, "tenant1", { timeoutMs: 50, retryDelayMs: 0 })
    ).rejects.toThrow(/timed out after 0 seconds|timed out/i);
    expect(task.cancel).toHaveBeenCalled();
  });

  it("fails honestly instead of hanging when the download-URL lookup never settles", async () => {
    mockTaskCompleting();
    mockGetUrl.mockImplementation(() => new Promise(() => {})); // never resolves
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(uploadVideoToStorage(file, "tenant1", { timeoutMs: 50 })).rejects.toThrow(
      /download link timed out/i
    );
  });

  it("still rejects with a timeout error even if cancelling the task throws", async () => {
    // Round-3 regression: the 12:05 verification saw a silent hang with NO
    // toast even though the round-2 timer should have fired. One way the
    // timeout can be silenced is if the cancellation itself throws — the
    // reject after onTimeout() would then never run and the caller would
    // hang forever. The rejection must fire no matter what cancel() does.
    const { task } = makeFakeTask();
    (task.cancel as jest.Mock).mockImplementation(() => {
      throw new Error("cancel exploded");
    });
    mockUpload.mockReturnValue(task);
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(
      uploadVideoToStorage(file, "tenant1", { timeoutMs: 50, retryDelayMs: 0 })
    ).rejects.toThrow(/timed out/i);
  });

  it("reports live upload progress through onProgress", async () => {
    // Round 3: a stall must be visible as a stuck percentage, not a bare
    // spinner. The observer's next callback feeds the form's progress bar.
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() => {
        callbacks.next?.({ bytesTransferred: 100, totalBytes: 400 });
        callbacks.complete?.();
      });
      return task;
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    const onProgress = jest.fn();
    await uploadVideoToStorage(file, "tenant1", { onProgress });
    expect(onProgress).toHaveBeenCalledWith(100, 400);
  });

  it("retries once with a fresh task when the first attempt times out, and succeeds", async () => {
    // Round 4: the 23:54 verification stalled at 0% for the full 120s —
    // the session-creation request never completed, and the SDK cannot
    // recover from a hanging XHR on its own. Stalls on this path are
    // transient (probed 28 Nov: stall once, 0.5s on retry), so a timeout
    // gets one fresh attempt instead of failing the user outright.
    const stalled = makeFakeTask();
    const completing = makeFakeTask();
    mockUpload
      .mockImplementationOnce(() => stalled.task) // never settles -> timeout
      .mockImplementation(() => {
        queueMicrotask(() => completing.callbacks.complete?.());
        return completing.task;
      });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    const url = await uploadVideoToStorage(file, "tenant1", {
      timeoutMs: 50,
      retryDelayMs: 0,
    });
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(stalled.task.cancel).toHaveBeenCalled();
    expect(mockRef).toHaveBeenCalledTimes(2);
    expect(url).toContain("firebasestorage.googleapis.com");
  });

  it("rejects with an honest timeout message — never blaming the Storage rules — when both attempts stall", async () => {
    // Round 4: the old timeout message blamed the Storage rules, but the
    // SDK evidence rules that out for a stall — a rules denial fails FAST
    // with storage/unauthorized, it does not stall for 120s. The message
    // must say the browser could not reach Storage, not send the owner to
    // change rules for a network stall.
    const { task } = makeFakeTask();
    mockUpload.mockReturnValue(task);
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    let caught: unknown;
    try {
      await uploadVideoToStorage(file, "tenant1", { timeoutMs: 50, retryDelayMs: 0 });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/could not reach Firebase Storage/i);
    expect((caught as Error).message).not.toMatch(/rules/i);
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(task.cancel).toHaveBeenCalledTimes(2);
  });

  it("does not retry a real Storage error", async () => {
    // Round 4: only a timeout gets a retry. A real Storage error means
    // the upload cannot succeed by trying again — retrying it would just
    // burn another timeout and delay the honest error.
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() =>
        callbacks.error?.({
          code: "storage/unauthorized",
          message: "User does not have permission to access 'videos/tenant1/123_test.mp4'.",
        })
      );
      return task;
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    await expect(
      uploadVideoToStorage(file, "tenant1", { timeoutMs: 50, retryDelayMs: 0 })
    ).rejects.toThrow(/storage\/unauthorized.*Storage rules/i);
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("rejects within the watchdog bound when the task never reports progress", async () => {
    // Round 5: the live stall sits at 0% — the resumable session is
    // never created, so `next` never fires with bytes > 0. The helper
    // must fail in ~30s (here 50ms via noProgressMs), not wait out the
    // full 120s, and the error must name CORS as the likely cause. The
    // watchdog trip is a timeout, so it gets the one retry — the
    // rejection comes from the second attempt.
    const { task } = makeFakeTask();
    mockUpload.mockReturnValue(task);
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    const started = Date.now();
    let caught: unknown;
    try {
      await uploadVideoToStorage(file, "tenant1", {
        timeoutMs: 5000,
        noProgressMs: 50,
        retryDelayMs: 0,
      });
    } catch (err) {
      caught = err;
    }
    const elapsed = Date.now() - started;
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/no progress/i);
    expect((caught as Error).message).toMatch(/CORS/i);
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(task.cancel).toHaveBeenCalledTimes(2);
    expect(elapsed).toBeLessThan(2000);
  });

  it("does not trip the watchdog when progress fires, and succeeds", async () => {
    // Round 5: any bytes transferred disarms the watchdog for that
    // attempt — a healthy upload must never be killed early.
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() => {
        callbacks.next?.({ bytesTransferred: 100, totalBytes: 400 });
        callbacks.complete?.();
      });
      return task;
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    const onProgress = jest.fn();
    const url = await uploadVideoToStorage(file, "tenant1", {
      noProgressMs: 50,
      timeoutMs: 5000,
      onProgress,
    });
    expect(url).toContain("firebasestorage.googleapis.com");
    expect(onProgress).toHaveBeenCalledWith(100, 400);
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("does not trip the watchdog after progress — a later stall hits the absolute timeout instead", async () => {
    // Round 5: progress disarms the watchdog permanently for the
    // attempt. If the upload then stalls mid-way, the 120s absolute
    // timeout (here 50ms) is what fires — and its message must be the
    // timeout message, not the no-progress message.
    const { task, callbacks } = makeFakeTask();
    mockUpload.mockImplementation(() => {
      queueMicrotask(() => callbacks.next?.({ bytesTransferred: 100, totalBytes: 400 }));
      return task; // never completes after the first progress report
    });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    let caught: unknown;
    try {
      await uploadVideoToStorage(file, "tenant1", {
        timeoutMs: 50,
        noProgressMs: 500,
        retryDelayMs: 0,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/timed out after/i);
    // The absolute-timeout message (not the watchdog's "made no progress
    // after N seconds" message) — the watchdog never tripped.
    expect((caught as Error).message).not.toMatch(/made no progress after/i);
  });

  it("retries once with a fresh task when the first attempt trips the watchdog, and succeeds", async () => {
    // Round 5: a watchdog trip is a timeout, so it gets the one retry
    // with a fresh task — a transient stall on the first attempt must
    // not fail the user when the second attempt transfers.
    const stalled = makeFakeTask();
    const completing = makeFakeTask();
    mockUpload
      .mockImplementationOnce(() => stalled.task) // never reports progress
      .mockImplementation(() => {
        queueMicrotask(() => {
          completing.callbacks.next?.({ bytesTransferred: 200, totalBytes: 400 });
          completing.callbacks.complete?.();
        });
        return completing.task;
      });
    const file = new File(["x"], "test.mp4", { type: "video/mp4" });
    const url = await uploadVideoToStorage(file, "tenant1", {
      timeoutMs: 5000,
      noProgressMs: 50,
      retryDelayMs: 0,
    });
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(stalled.task.cancel).toHaveBeenCalled();
    expect(url).toContain("firebasestorage.googleapis.com");
  });
});
