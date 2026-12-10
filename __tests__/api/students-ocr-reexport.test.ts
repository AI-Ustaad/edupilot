// T10 regression tests: app/api/v1/students/ocr is a bare re-export of
// ocr-admission, so the alias route must enforce exactly the same auth /
// tenant / permission wrappers as the target route.
import * as fs from "fs";
import * as path from "path";

const mockCreateWorker = jest.fn();
const mockProcessDocument = jest.fn();

jest.mock("tesseract.js", () => ({ createWorker: mockCreateWorker }));
jest.mock("pdf-parse", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("mammoth", () => ({ extractRawText: jest.fn() }));
jest.mock("@/services/OCRService", () => ({
  OCRService: jest.fn().mockImplementation(() => ({
    processDocument: mockProcessDocument,
  })),
}));

import { POST as ocrAliasPOST } from "@/app/api/v1/students/ocr/route";
import { POST as ocrAdmissionPOST } from "@/app/api/v1/students/ocr-admission/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { enforceAiQuota, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/lib/ai/ai-quota-guard", () => ({
  enforceAiQuota: jest.fn(),
  createAiErrorResponse: jest.fn(),
  recordAiTelemetry: jest.fn(),
}));
jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn().mockReturnValue({
      doc: jest.fn().mockReturnValue({
        get: jest.fn().mockResolvedValue({ exists: true, data: () => ({ tenantId: "tenant123" }) }),
      }),
      add: jest.fn().mockResolvedValue({ id: "doc123" }),
    }),
  },
}));
jest.mock("@/lib/logger/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

describe("students/ocr alias route is protected by ocr-admission wrappers [T10]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: "user123",
      tenantId: "tenant123",
      role: "admin",
    });
    (enforceAiQuota as jest.Mock).mockResolvedValue({ allowed: true });
    (recordAiTelemetry as jest.Mock).mockResolvedValue(undefined);
  });

  it("re-exports the exact composed ocr-admission handler (wrappers included)", () => {
    expect(ocrAliasPOST).toBe(ocrAdmissionPOST);
  });

  it("returns 401 when not authenticated (withAuth wrapper is active on the alias)", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue(null);
    const formData = new FormData();
    formData.append("file", new File(["x"], "doc.png", { type: "image/png" }));
    const req = new Request("http://localhost/api/v1/students/ocr", {
      method: "POST",
      body: formData,
    });
    const res = await (ocrAliasPOST as any)(req, {});
    expect(res.status).toBe(401);
    expect(mockProcessDocument).not.toHaveBeenCalled();
  });
});

describe("demo Sentry routes are removed [T10]", () => {
  it("sentry-example API route file does not exist", () => {
    expect(
      fs.existsSync(path.join(process.cwd(), "app/api/sentry-example-api/route.ts"))
    ).toBe(false);
  });

  it("sentry-example page does not exist", () => {
    expect(
      fs.existsSync(path.join(process.cwd(), "app/sentry-example-page/page.tsx"))
    ).toBe(false);
  });

  it("Sentry config is kept", () => {
    expect(fs.existsSync(path.join(process.cwd(), "sentry.server.config.ts"))).toBe(true);
    expect(fs.existsSync(path.join(process.cwd(), "sentry.edge.config.ts"))).toBe(true);
  });
});
