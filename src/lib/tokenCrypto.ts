// Pure helpers for one-time auth tokens (no DB access; unit-testable).
import { createHash, randomBytes } from "crypto";

export const AUTH_TOKEN_TYPES = ["verify_email", "reset_password"] as const;
export type AuthTokenType = (typeof AUTH_TOKEN_TYPES)[number];

/** 32 random bytes, base64url (43 chars). This is what goes in the link. */
export function generateRawToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 (hex) of a raw token. Only this is stored. */
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

/** Cheap shape check before touching the DB (base64url, sane length). */
export function looksLikeToken(raw: unknown): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(raw);
}

/** Whether a stored token can still be used at `now`. */
export function isTokenUsable(
  token: { usedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  return token.usedAt === null && token.expiresAt.getTime() > now.getTime();
}
