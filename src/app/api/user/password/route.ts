import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import type { Session } from "next-auth";
import { auth, createSessionUpgradeToken, unstable_update } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseJson, z, zPassword } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

const PasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(200),
  newPassword: zPassword,
});

/**
 * PUT /api/user/password
 * Changes the password and bumps sessionVersion, which signs out every other
 * session. The response carries `sessionUpgradeToken`; the client should call
 * `update({ sessionUpgradeToken })` (useSession) to keep the current session.
 * We also try to upgrade the current session's cookie server-side.
 */
export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, PasswordSchema);
    if (!parsed.ok) return parsed.response;
    const { currentPassword, newPassword } = parsed.data;

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, password: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) {
      return NextResponse.json(
        { error: "Incorrect current password" },
        { status: 400 },
      );
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 12);

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedNewPassword, sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });

    await audit({
      actor: sessionActor(session),
      action: "user.password.change",
      entity: "User",
      entityId: user.id,
      details: { otherSessionsSignedOut: true },
      req,
    });

    const sessionUpgradeToken = createSessionUpgradeToken(user.id, updated.sessionVersion);

    if (sessionUpgradeToken) {
      try {
        // Re-issues this request's session cookie with the new sessionVersion.
        await unstable_update({ sessionUpgradeToken } as unknown as Partial<Session>);
      } catch (err) {
        console.warn("[password] server-side session upgrade failed; client must call update():", err);
      }
    }

    return NextResponse.json({ message: "Password updated successfully", sessionUpgradeToken });
  } catch (error) {
    console.error("PUT Password Error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
