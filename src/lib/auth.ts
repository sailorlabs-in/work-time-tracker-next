import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { createHmac } from "crypto";
import { prisma } from "./db";
import { authConfig } from "./auth.config";
import { safeEqual } from "./cronAuth";
import {
  AUTH_IP_RATE_LIMIT,
  AUTH_RATE_LIMIT,
  getClientIp,
  rateLimit,
  refundRateLimit,
  resetRateLimit,
} from "./rateLimit";

/** Thrown from authorize() when too many attempts were made; client sees `code: "rate_limited"`. */
class RateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

/** Correct password, but the email address hasn't been confirmed yet. */
class EmailNotVerifiedSignin extends CredentialsSignin {
  code = "email_not_verified";
}

// ── Session upgrade tokens ───────────────────────────────────────────────────
// Changing the password bumps User.sessionVersion, which logs out every other
// session. The session that made the change receives a short-lived signed
// token; presenting it via `update({ sessionUpgradeToken })` lets that one
// session adopt the new version. A plain `update()` can NOT adopt a newer
// sessionVersion, otherwise any stale/stolen session could revive itself.

const UPGRADE_TOKEN_TTL_MS = 5 * 60 * 1000;

function authSecret(): string | undefined {
  return process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
}

function signUpgrade(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`session-upgrade:${payload}`).digest("base64url");
}

export function createSessionUpgradeToken(userId: string, sessionVersion: number): string | null {
  const secret = authSecret();
  if (!secret) return null;
  const payload = `${userId}.${sessionVersion}.${Date.now() + UPGRADE_TOKEN_TTL_MS}`;
  return `${payload}.${signUpgrade(payload, secret)}`;
}

function verifySessionUpgradeToken(token: unknown, userId: string): number | null {
  const secret = authSecret();
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [tokUserId, versionStr, expStr, sig] = parts;
  const payload = `${tokUserId}.${versionStr}.${expStr}`;
  if (!safeEqual(sig, signUpgrade(payload, secret))) return null;
  if (tokUserId !== userId) return null;
  if (!(Number(expStr) > Date.now())) return null;
  const version = Number(versionStr);
  return Number.isInteger(version) ? version : null;
}

export const { handlers, signIn, signOut, auth, unstable_update } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const rawEmail = typeof credentials?.email === "string" ? credentials.email.trim() : "";
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!rawEmail || !password || rawEmail.length > 320 || password.length > 200) {
          return null;
        }
        const email = rawEmail.toLowerCase();

        // Per-instance rate limiting (see src/lib/rateLimit.ts).
        const ip = getClientIp(request?.headers);
        const pairKey = `login:${ip}:${email}`;
        if (
          !rateLimit(`login-ip:${ip}`, AUTH_IP_RATE_LIMIT).ok ||
          !rateLimit(pairKey, AUTH_RATE_LIMIT).ok
        ) {
          throw new RateLimitedSignin();
        }

        // Exact match first, then case-insensitive so legacy mixed-case
        // accounts (registered before emails were normalised) still work.
        const user =
          (await prisma.user.findUnique({ where: { email: rawEmail } })) ??
          (await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            orderBy: { createdAt: "asc" },
          }));

        if (!user) return null;

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) return null;

        // Only accounts that registered under the verification regime (they
        // were issued a verify_email token) are gated, so legacy accounts
        // stay safe even if the emailVerified back-fill never ran. If an
        // admin later turns verification off, pending accounts may sign in.
        if (!user.emailVerified) {
          const [issued, settings] = await Promise.all([
            prisma.authToken.findFirst({
              where: { userId: user.id, type: "verify_email" },
              select: { id: true },
            }),
            prisma.appSettings.findUnique({
              where: { id: "global" },
              select: { requireEmailVerification: true },
            }),
          ]);
          if (issued && settings?.requireEmailVerification) {
            // The password was right — don't let this count as a failed guess.
            resetRateLimit(pairKey);
            refundRateLimit(`login-ip:${ip}`);
            throw new EmailNotVerifiedSignin();
          }
        }

        // Only failed attempts should count: many colleagues behind one
        // office NAT IP must be able to sign in in the morning.
        resetRateLimit(pairKey);
        refundRateLimit(`login-ip:${ip}`);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          isAdmin: user.isAdmin,
          notificationsEnabled: user.notificationsEnabled,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params) {
      const token = await authConfig.callbacks.jwt(params);
      const { trigger, session } = params;

      if (trigger === "update" && token.id) {
        // Refresh mutable claims from the DB; never trust client-sent data.
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id },
          select: { sessionVersion: true, isAdmin: true, notificationsEnabled: true },
        });
        if (dbUser) {
          token.isAdmin = dbUser.isAdmin;
          token.notificationsEnabled = dbUser.notificationsEnabled;

          const upgradeTo = verifySessionUpgradeToken(
            (session as { sessionUpgradeToken?: unknown } | undefined)?.sessionUpgradeToken,
            token.id,
          );
          if (upgradeTo !== null && upgradeTo === dbUser.sessionVersion) {
            token.sessionVersion = dbUser.sessionVersion;
          }
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        // Fetch current user from database to check session version/status
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id },
          select: { sessionVersion: true, isAdmin: true, notificationsEnabled: true },
        });

        const tokenVersion = token.sessionVersion ?? 0;

        // If user no longer exists, or session version doesn't match
        if (!dbUser || dbUser.sessionVersion !== tokenVersion) {
          return { ...session, user: undefined } as unknown as typeof session;
        }

        session.user.id = token.id;
        session.user.isAdmin = dbUser.isAdmin;
        session.user.notificationsEnabled = dbUser.notificationsEnabled;
      }
      return session;
    },
  },
});
