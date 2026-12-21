import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { consumeAuthToken, findAuthToken, invalidateAuthTokens } from "@/lib/authTokens";
import { audit } from "@/lib/audit";
import { tooManyRequests } from "@/lib/apiErrors";
import { AUTH_IP_RATE_LIMIT, getClientIp, rateLimit } from "@/lib/rateLimit";
import { parseJson, z } from "@/lib/validation";

const VerifySchema = z.object({ token: z.string().min(1, "Missing token").max(200) });

/**
 * POST /api/auth/verify-email { token }
 *  200 { verified: true, alreadyVerified?: true, email }
 *  400 { error, code: "invalid_or_expired" }
 * Called from the /verify-email page after mount (never on GET), so link
 * scanners in mail clients can't burn the token.
 */
export async function POST(req: Request) {
  try {
    const limited = rateLimit(`verify-email:${getClientIp(req.headers)}`, AUTH_IP_RATE_LIMIT);
    if (!limited.ok) return tooManyRequests(limited);

    const parsed = await parseJson(req, VerifySchema);
    if (!parsed.ok) return parsed.response;
    const { token } = parsed.data;

    const userId = await consumeAuthToken(token, "verify_email");
    if (!userId) {
      // A second click on an already-used link of a verified account is fine.
      const existing = await findAuthToken(token, "verify_email");
      if (existing?.usedAt) {
        const owner = await prisma.user.findUnique({
          where: { id: existing.userId },
          select: { email: true, emailVerified: true },
        });
        if (owner?.emailVerified) {
          return NextResponse.json({ verified: true, alreadyVerified: true, email: owner.email });
        }
      }
      return NextResponse.json(
        { error: "This verification link is invalid or has expired.", code: "invalid_or_expired" },
        { status: 400 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerified: true },
    });
    if (!user) {
      return NextResponse.json(
        { error: "This verification link is invalid or has expired.", code: "invalid_or_expired" },
        { status: 400 },
      );
    }

    if (!user.emailVerified) {
      await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
    }
    await invalidateAuthTokens(user.id, "verify_email");

    await audit({
      actor: { id: user.id, email: user.email },
      action: "user.email.verify",
      targetUserId: user.id,
      entity: "User",
      entityId: user.id,
      req,
    });

    return NextResponse.json({ verified: true, email: user.email });
  } catch (error) {
    console.error("Verify email error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
