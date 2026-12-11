const mockSend = jest.fn().mockResolvedValue({ data: { id: "msg-1" }, error: null });

jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send: mockSend } })),
}));

import { sendEmail } from "@/lib/email";

describe("sendEmail attachments (scheduled report CSV delivery)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RESEND_API_KEY = "test-key";
  });

  it("passes CSV attachments through to Resend", async () => {
    const content = Buffer.from("Student\nAli Ahmed", "utf-8").toString("base64");
    const result = await sendEmail("admin@school.com", "Report", "<p>hi</p>", {
      attachments: [{ filename: "report-2026-12-08.csv", content, contentType: "text/csv" }],
    });

    expect(result.success).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(1);
    const payload = mockSend.mock.calls[0][0];
    expect(payload.to).toBe("admin@school.com");
    expect(payload.attachments).toEqual([
      { filename: "report-2026-12-08.csv", content, contentType: "text/csv" },
    ]);
  });

  it("sends without an attachments key when no attachments are given (existing callers unchanged)", async () => {
    await sendEmail("admin@school.com", "Hello", "<p>hi</p>");
    const payload = mockSend.mock.calls[0][0];
    expect(payload).not.toHaveProperty("attachments");
  });
});

describe("sendEmail sender identity (batch 2 item C)", () => {
  const originalFrom = process.env.RESEND_FROM_EMAIL;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RESEND_API_KEY = "re_test_key";
  });
  afterEach(() => {
    if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = originalFrom;
  });

  it("defaults to the historical hardcoded sender when RESEND_FROM_EMAIL is unset", async () => {
    delete process.env.RESEND_FROM_EMAIL;
    await sendEmail("admin@school.com", "Hello", "<p>hi</p>");
    expect(mockSend.mock.calls[0][0].from).toBe("EduPilot <noreply@edupilot.com>");
  });

  it("uses RESEND_FROM_EMAIL when configured (verified-domain override)", async () => {
    process.env.RESEND_FROM_EMAIL = "EduPilot <noreply@school.example.edu>";
    await sendEmail("admin@school.com", "Hello", "<p>hi</p>");
    expect(mockSend.mock.calls[0][0].from).toBe("EduPilot <noreply@school.example.edu>");
  });

  it("ignores a blank RESEND_FROM_EMAIL", async () => {
    process.env.RESEND_FROM_EMAIL = "   ";
    await sendEmail("admin@school.com", "Hello", "<p>hi</p>");
    expect(mockSend.mock.calls[0][0].from).toBe("EduPilot <noreply@edupilot.com>");
  });
});
