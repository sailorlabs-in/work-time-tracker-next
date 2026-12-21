import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { getAppName } from "@/lib/brand";

// SMTP configuration (all via env):
//   SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE ("true" for port 465),
//   SMTP_USER, SMTP_PASS, MAIL_FROM (e.g. "WorkTracker <no-reply@example.com>")
//   APP_URL (public base URL used in links; falls back to NEXTAUTH_URL)
// When SMTP_HOST is not set, emails are written to the server log instead so
// local development still works.

let transporter: Transporter | null = null;

export function isEmailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST);
}

function getTransporter(): Transporter | null {
  if (!isEmailConfigured()) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
  }
  return transporter;
}

/** Public base URL of the app, without a trailing slash. */
export function getAppUrl(req?: Request): string {
  const fromEnv = process.env.APP_URL || process.env.NEXTAUTH_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  if (req) return new URL(req.url).origin;
  return "http://localhost:3100";
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface MailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends an email. Returns true if it was handed to the SMTP server. */
export async function sendMail({ to, subject, text, html }: MailInput): Promise<boolean> {
  const t = getTransporter();
  if (!t) {
    console.info(`[email] SMTP not configured — would send to ${to}: ${subject}\n${text}`);
    return false;
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || `${getAppName()} <no-reply@localhost>`,
    to,
    subject,
    text,
    html,
  });
  return true;
}

function layout(title: string, bodyHtml: string): string {
  const app = escapeHtml(getAppName());
  return `<!DOCTYPE html><html><body style="margin:0;background:#f4f4f7;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td><p style="margin:0 0 4px;font-size:13px;color:#6b7280">${app}</p>
<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h1>${bodyHtml}</td></tr></table>
</td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(label)}</a></p>
<p style="font-size:12px;color:#6b7280;word-break:break-all">Or paste this link into your browser:<br>${escapeHtml(href)}</p>`;
}

export function verificationEmail(name: string | null, link: string, expiresHours: number) {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const subject = `Confirm your email for ${getAppName()}`;
  const text = `${greeting}\n\nConfirm your email address to finish setting up your account:\n${link}\n\nThis link expires in ${expiresHours} hours. If you didn't sign up, ignore this email.`;
  const html = layout(
    "Confirm your email",
    `<p>${escapeHtml(greeting)}</p><p>Confirm your email address to finish setting up your account.</p>${button(link, "Confirm email")}<p style="font-size:13px;color:#6b7280">This link expires in ${expiresHours} hours. If you didn't sign up, you can ignore this email.</p>`,
  );
  return { subject, text, html };
}

export function passwordResetEmail(name: string | null, link: string, expiresMinutes: number) {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const subject = `Reset your ${getAppName()} password`;
  const text = `${greeting}\n\nSomeone (hopefully you) asked to reset your password. Use this link to choose a new one:\n${link}\n\nThis link expires in ${expiresMinutes} minutes and can be used once. If you didn't ask for this, ignore this email — your password stays the same.`;
  const html = layout(
    "Reset your password",
    `<p>${escapeHtml(greeting)}</p><p>Someone (hopefully you) asked to reset your password. Use the button below to choose a new one.</p>${button(link, "Choose a new password")}<p style="font-size:13px;color:#6b7280">This link expires in ${expiresMinutes} minutes and can be used once. If you didn't ask for this, ignore this email — your password stays the same.</p>`,
  );
  return { subject, text, html };
}

/** Generic notice email: a title, some plain-text paragraphs and an optional button. */
export function noticeEmail(
  title: string,
  paragraphs: string[],
  cta?: { href: string; label: string },
) {
  const subject = `${title} — ${getAppName()}`;
  const text = `${paragraphs.join("\n\n")}${cta ? `\n\n${cta.label}: ${cta.href}` : ""}`;
  const html = layout(
    title,
    `${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}${cta ? button(cta.href, cta.label) : ""}`,
  );
  return { subject, text, html };
}
