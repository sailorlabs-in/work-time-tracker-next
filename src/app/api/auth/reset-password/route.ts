import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { consumeAuthToken, invalidateAuthTokens } from "@/lib/authTokens";
import { audit } from "@/lib/audit";
import { tooManyRequests } from "@/lib/apiErrors";
import { AUTH_RATE_LIMIT, getClientIp, rateLimit } from "@/lib/rateLimit";
import { parseJson, z, zPassword } from "@/lib/validation";

const ResetSchema = z.object({
  token: z.string().min(1, "Missing token").max(200),
  newPassword: zPassword,
});

/**
 * POST /api/auth/reset-password { token, newPassword }
 *  200 { message }  — every existing session is signed out
 *  400 { error, code: "invalid_or_expired" } · 429 rate limited
 */
export async function POST(req: Request) {
  try {
    const limited = rateLimit(`reset-password:${getClientIp(req.headers)}`, AUTH_RATE_LIMIT);
    if (!limited.ok) return tooManyRequests(limited);

    const parsed = await parseJson(req, ResetSchema);
    if (!parsed.ok) return parsed.response;
    const { token, newPassword } = parsed.data;

    const userId = await consumeAuthToken(token, "reset_password");
    if (!userId) {
      return NextResponse.json(
        { error: "This reset link is invalid or has expired. Please request a new one.", code: "invalid_or_expired" },
        { status: 400 },
      );
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    const before = await prisma.user.findUnique({
      where: { id: userId },
      select: { emailVerified: true },
    });
    if (!before) {
      return NextResponse.json(
        { error: "This reset link is invalid or has expired. Please request a new one.", code: "invalid_or_expired" },
        { status: 400 },
      );
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        password: hashed,
        sessionVersion: { increment: 1 },
        // Receiving the reset email proves they own the address.
        ...(before.emailVerified ? {} : { emailVerified: new Date() }),
      },
      select: { id: true, email: true },
    });
    await invalidateAuthTokens(user.id, "reset_password");
    if (!before.emailVerified) await invalidateAuthTokens(user.id, "verify_email");

    await audit({
      actor: { id: user.id, email: user.email },
      action: "user.password.reset",
      targetUserId: user.id,
      entity: "User",
      entityId: user.id,
      details: { emailVerifiedByReset: !before.emailVerified },
      req,
    });

    return NextResponse.json({ message: "Your password has been reset. You can sign in now." });
  } catch (error) {
    console.error("Reset password error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
