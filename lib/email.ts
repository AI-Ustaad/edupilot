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

/**
 * Sender identity. RESEND_FROM_EMAIL lets the owner point sending at
 * a domain verified in Resend (e.g. "EduPilot <noreply@school.edu>")
 * without a code change; unset keeps the historical default. The
 * domain in the from-address MUST be verified in Resend or every
 * send fails with "The <domain> domain is not verified".
 */
export function resolveEmailFrom(): string {
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  return configured ? configured : "EduPilot <noreply@edupilot.com>";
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
      from: resolveEmailFrom(),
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