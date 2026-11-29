// __tests__/storage/firebase-storage-provider-bucket.test.ts
// B12 follow-up: the server-side FirebaseStorageProvider fell back to the
// bucket "edupilot.appspot.com" (missing "-d262f") whenever no bucket name
// was passed and FIREBASE_STORAGE_BUCKET was unset, while
// lib/env.client.ts and lib/env.server.ts both default to
// "edupilot-d262f.appspot.com" — and lib/firebase-admin.ts initialises the
// Admin SDK with that same bucket. A no-arg provider therefore targeted a
// bucket that does not exist, so every server-side upload/delete/signed-URL
// call through it went to the wrong bucket. These tests pin the fallback to
// "edupilot-d262f.appspot.com" and pin the precedence: explicit constructor
// argument > FIREBASE_STORAGE_BUCKET env var > built-in fallback. They do
// not touch upload/retry logic (B12 round 4 owns that).
import { FirebaseStorageProvider } from "@/lib/storage/providers/firebase-storage.provider";
import { adminStorage } from "@/lib/firebase-admin";

jest.mock("@/lib/firebase-admin", () => ({
  adminStorage: {
    bucket: jest.fn(),
  },
}));

const EXPECTED_BUCKET = "edupilot-d262f.appspot.com";

const mockBucket = adminStorage.bucket as jest.Mock;

function makeMockFile() {
  return {
    save: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    getMetadata: jest.fn().mockResolvedValue([
      {
        contentType: "application/pdf",
        size: 123,
        timeCreated: "2026-11-29T00:00:00.000Z",
        name: "tenants/tenant_1/files/test.pdf",
        metadata: {},
      },
    ]),
    getSignedUrl: jest.fn().mockResolvedValue(["https://example.invalid/signed"]),
  };
}

describe("FirebaseStorageProvider bucket resolution (B12 follow-up)", () => {
  const ORIGINAL_ENV = process.env.FIREBASE_STORAGE_BUCKET;

  beforeEach(() => {
    jest.clearAllMocks();
    mockBucket.mockImplementation(() => ({
      file: jest.fn().mockReturnValue(makeMockFile()),
      getFiles: jest.fn().mockResolvedValue([[]]),
    }));
  });

  afterEach(() => {
    if (ORIGINAL_ENV === undefined) {
      delete process.env.FIREBASE_STORAGE_BUCKET;
    } else {
      process.env.FIREBASE_STORAGE_BUCKET = ORIGINAL_ENV;
    }
  });

  it("falls back to edupilot-d262f.appspot.com when no bucket is given and the env var is unset", async () => {
    delete process.env.FIREBASE_STORAGE_BUCKET;

    const provider = new FirebaseStorageProvider();
    const result = await provider.upload(Buffer.from("test-content"), "test.pdf", {
      tenantId: "tenant_1",
      userId: "user_1",
    });

    expect(mockBucket).toHaveBeenCalledWith(EXPECTED_BUCKET);
    expect(result.url).toContain(`/b/${EXPECTED_BUCKET}/o/`);
    expect(result.url).not.toContain("edupilot.appspot.com");
  });

  it("uses the fallback bucket for delete and signed URLs too, not just upload", async () => {
    delete process.env.FIREBASE_STORAGE_BUCKET;

    const provider = new FirebaseStorageProvider();
    await provider.delete("tenants/tenant_1/files/test.pdf", "tenant_1");
    await provider.getSignedUrl("tenants/tenant_1/files/test.pdf", "tenant_1");

    expect(mockBucket).toHaveBeenCalledTimes(2);
    expect(mockBucket).toHaveBeenCalledWith(EXPECTED_BUCKET);
  });

  it("prefers the FIREBASE_STORAGE_BUCKET env var over the built-in fallback", async () => {
    process.env.FIREBASE_STORAGE_BUCKET = "custom-bucket.appspot.com";

    const provider = new FirebaseStorageProvider();
    await provider.upload(Buffer.from("test-content"), "test.pdf", {
      tenantId: "tenant_1",
      userId: "user_1",
    });

    expect(mockBucket).toHaveBeenCalledWith("custom-bucket.appspot.com");
  });

  it("prefers an explicit constructor bucket over the env var and the fallback", async () => {
    process.env.FIREBASE_STORAGE_BUCKET = "custom-bucket.appspot.com";

    const provider = new FirebaseStorageProvider("explicit-bucket.appspot.com");
    await provider.upload(Buffer.from("test-content"), "test.pdf", {
      tenantId: "tenant_1",
      userId: "user_1",
    });

    expect(mockBucket).toHaveBeenCalledWith("explicit-bucket.appspot.com");
  });

  it("matches the storageBucket defaults in lib/env.client.ts and lib/env.server.ts", async () => {
    // The env modules default to the same bucket; the provider fallback must
    // never drift from them again. Imported here so a future rename of the
    // project bucket fails this test loudly instead of silently forking.
    const { clientEnv } = await import("@/lib/env.client");
    const { serverEnv } = await import("@/lib/env.server");

    expect(clientEnv.storageBucket).toBe(EXPECTED_BUCKET);
    expect(serverEnv.storageBucket).toBe(EXPECTED_BUCKET);
  });
});
