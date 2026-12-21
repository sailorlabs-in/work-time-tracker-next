import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseJson, z, zEmail, zPassword } from "@/lib/validation";
import { AUTH_RATE_LIMIT, getClientIp, rateLimit } from "@/lib/rateLimit";
import { tooManyRequests } from "@/lib/apiErrors";
import { evaluateSignup, getAppSettings } from "@/lib/appSettings";
import { sendVerificationEmail } from "@/lib/authEmails";
import { audit } from "@/lib/audit";
import { getAppUrl } from "@/lib/email";

const RegisterSchema = z.object({
  name: z.string().trim().max(100, "Name is too long").optional().nullable(),
  email: zEmail,
  password: zPassword,
});

/**
 * POST /api/auth/register { name?, email, password }
 *  201 { user, verificationRequired: false }               → sign in right away
 *  201 { user, verificationRequired: true, emailSent }     → check inbox first
 *  403 { error, code: "signup_closed" | "domain_not_allowed" }
 *  409 { error }  already registered · 429 rate limited (Retry-After)
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const limited = rateLimit(`register:${ip}`, AUTH_RATE_LIMIT);
    if (!limited.ok) {
      return tooManyRequests(limited, "Too many registration attempts. Please try again later.");
    }

    const parsed = await parseJson(req, RegisterSchema);
    if (!parsed.ok) return parsed.response;
    const { name, email, password } = parsed.data;

    const settings = await getAppSettings();
    const decision = evaluateSignup(email, settings);
    if (!decision.allowed) {
      return NextResponse.json(
        {
          error: decision.message,
          code: decision.reason === "closed" ? "signup_closed" : "domain_not_allowed",
        },
        { status: 403 },
      );
    }

    // Case-insensitive so "Foo@x.com" can't be registered next to "foo@x.com".
    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "User already exists" },
        { status: 409 },
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const needsVerification = decision.needsVerification;

    const user = await prisma.user.create({
      data: {
        name: name || email.split("@")[0],
        email,
        password: hashedPassword,
        emailVerified: needsVerification ? null : new Date(),
      },
      select: { id: true, name: true, email: true },
    });

    // Issuing the token also marks the account as "must verify" for login.
    const emailSent = needsVerification ? await sendVerificationEmail(user, getAppUrl(req)) : false;

    await audit({
      actor: { id: user.id, email: user.email },
      action: "user.register",
      targetUserId: user.id,
      entity: "User",
      entityId: user.id,
      details: { verificationRequired: needsVerification, emailSent },
      req,
    });

    return NextResponse.json(
      {
        user,
        verificationRequired: needsVerification,
        ...(needsVerification ? { emailSent } : {}),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "User already exists" }, { status: 409 });
    }
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
