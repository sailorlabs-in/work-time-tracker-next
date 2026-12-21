import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/db";
import { emailLookupWhere, sendPasswordResetEmail } from "@/lib/authEmails";
import { tooManyRequests } from "@/lib/apiErrors";
import { getAppUrl } from "@/lib/email";
import {
  EMAIL_SEND_IP_RATE_LIMIT,
  EMAIL_SEND_RATE_LIMIT,
  getClientIp,
  rateLimit,
} from "@/lib/rateLimit";
import { parseJson, z, zEmail } from "@/lib/validation";

const ForgotSchema = z.object({ email: zEmail });

const GENERIC_MESSAGE =
  "If an account exists for that email, we've sent a link to reset your password.";

/**
 * POST /api/auth/forgot-password { email }
 * Always 200 { message } (no account enumeration); 429 when rate limited.
 */
export async function POST(req: Request) {
  try {
    const parsed = await parseJson(req, ForgotSchema);
    if (!parsed.ok) return parsed.response;
    const { email } = parsed.data;

    const ip = getClientIp(req.headers);
    const ipLimit = rateLimit(`forgot-ip:${ip}`, EMAIL_SEND_IP_RATE_LIMIT);
    if (!ipLimit.ok) return tooManyRequests(ipLimit);
    const pairLimit = rateLimit(`forgot:${ip}:${email}`, EMAIL_SEND_RATE_LIMIT);
    if (!pairLimit.ok) return tooManyRequests(pairLimit);

    const user = await prisma.user.findFirst({
      where: emailLookupWhere(email),
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true },
    });

    if (user) {
      // Send after the response so timing doesn't reveal whether it exists.
      const appUrl = getAppUrl(req);
      after(() => sendPasswordResetEmail(user, appUrl).then(() => undefined));
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch (error) {
    console.error("Forgot password error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
