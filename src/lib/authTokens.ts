import "server-only";
import { prisma } from "@/lib/db";
import {
  type AuthTokenType,
  generateRawToken,
  hashToken,
  looksLikeToken,
} from "@/lib/tokenCrypto";

export { AUTH_TOKEN_TYPES, type AuthTokenType } from "@/lib/tokenCrypto";

export const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_PASSWORD_TTL_MS = 30 * 60 * 1000;

/**
 * Issues a new one-time token and returns the RAW value (to be emailed).
 * Only its SHA-256 hash is stored. Any other unused token of the same type
 * for the user is invalidated, so only the newest link works.
 */
export async function createAuthToken(
  userId: string,
  type: AuthTokenType,
  ttlMs: number,
): Promise<string> {
  const raw = generateRawToken();
  const now = new Date();
  await prisma.$transaction([
    prisma.authToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.authToken.create({
      data: {
        userId,
        type,
        tokenHash: hashToken(raw),
        expiresAt: new Date(now.getTime() + ttlMs),
      },
    }),
  ]);
  return raw;
}

/**
 * Atomically marks a token as used. Returns the owner's userId, or null when
 * the token is unknown, of another type, already used or expired. Safe
 * against double submission: only one caller can flip usedAt.
 */
export async function consumeAuthToken(raw: unknown, type: AuthTokenType): Promise<string | null> {
  if (!looksLikeToken(raw)) return null;
  const tokenHash = hashToken(raw);
  const now = new Date();
  const { count } = await prisma.authToken.updateMany({
    where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (count !== 1) return null;
  const token = await prisma.authToken.findUnique({
    where: { tokenHash },
    select: { userId: true },
  });
  return token?.userId ?? null;
}

/** Looks a token up without consuming it (e.g. to explain why it failed). */
export async function findAuthToken(raw: unknown, type: AuthTokenType) {
  if (!looksLikeToken(raw)) return null;
  return prisma.authToken.findFirst({
    where: { tokenHash: hashToken(raw), type },
    select: { userId: true, usedAt: true, expiresAt: true },
  });
}

/** Marks every unused token of `type` for the user as used. */
export async function invalidateAuthTokens(userId: string, type: AuthTokenType): Promise<void> {
  await prisma.authToken.updateMany({
    where: { userId, type, usedAt: null },
    data: { usedAt: new Date() },
  });
}

/** True if the user ever had a token of this type (used by the login gate). */
export async function hasAuthTokenOfType(userId: string, type: AuthTokenType): Promise<boolean> {
  const t = await prisma.authToken.findFirst({ where: { userId, type }, select: { id: true } });
  return t !== null;
}
