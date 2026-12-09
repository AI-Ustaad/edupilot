import { Resend } from "resend";
import { logger } from "@/lib/logger/logger";

let resend: Resend | null = null;

function getResend(): Resend | null {
  if (!process.env.RESEND_API_KEY) {
    return null;
  }

  if (!resend) {
    resend = new Resend(process.env.RESEND_API_KEY);
  }

  return resend;
}

export interface EmailAttachment {
  /** File name shown to the recipient, e.g. `attendance-report.csv`. */
  filename: string;
  /** Base64-encoded file content (what Resend accepts). */
  content: string;
  contentType?: string;
}

export interface SendEmailOptions {
  attachments?: EmailAttachment[];
}

export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  options?: SendEmailOptions
) {
  const client = getResend();

  if (!client) {
    logger.warn("RESEND_API_KEY not configured.");
    return {
      success: false,
      error: "Email service not configured",
    };
  }

  try {
    const { data, error } = await client.emails.send({
      from: "EduPilot <noreply@edupilot.com>",
      to,
      subject,
      html,
      ...(options?.attachments?.length
        ? {
            attachments: options.attachments.map((a) => ({
              filename: a.filename,
              content: a.content,
              contentType: a.contentType,
            })),
          }
        : {}),
    });

    if (error) {
      return {
        success: false,
        error,
      };
    }

    return {
      success: true,
      id: data?.id,
    };
  } catch (err) {
    return {
      success: false,
      error: err,
    };
  }
}