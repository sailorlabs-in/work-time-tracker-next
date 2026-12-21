import "server-only";
import {
  RESET_PASSWORD_TTL_MS,
  VERIFY_EMAIL_TTL_MS,
  createAuthToken,
} from "@/lib/authTokens";
import { passwordResetEmail, sendMail, verificationEmail } from "@/lib/email";

interface MailUser {
  id: string;
  name: string | null;
  email: string;
}

/**
 * Issues a fresh verify_email token and emails the link.
 * Returns true when the message was handed to SMTP. Never throws.
 */
export async function sendVerificationEmail(user: MailUser, appUrl: string): Promise<boolean> {
  try {
    const token = await createAuthToken(user.id, "verify_email", VERIFY_EMAIL_TTL_MS);
    const link = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    const mail = verificationEmail(user.name, link, VERIFY_EMAIL_TTL_MS / 3_600_000);
    return await sendMail({ to: user.email, ...mail });
  } catch (err) {
    console.error("[auth-email] failed to send verification email:", err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Issues a fresh reset_password token and emails the link.
 * Returns true when the message was handed to SMTP. Never throws.
 */
export async function sendPasswordResetEmail(user: MailUser, appUrl: string): Promise<boolean> {
  try {
    const token = await createAuthToken(user.id, "reset_password", RESET_PASSWORD_TTL_MS);
    const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    const mail = passwordResetEmail(user.name, link, RESET_PASSWORD_TTL_MS / 60_000);
    return await sendMail({ to: user.email, ...mail });
  } catch (err) {
    console.error("[auth-email] failed to send password reset email:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Case-insensitive user lookup by email (legacy mixed-case accounts too). */
export function emailLookupWhere(email: string) {
  return { email: { equals: email, mode: "insensitive" as const } };
}
