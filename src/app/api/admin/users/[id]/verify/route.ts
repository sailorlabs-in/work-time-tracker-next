import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { invalidateAuthTokens } from "@/lib/authTokens";
import { audit, sessionActor } from "@/lib/audit";

/** PUT /api/admin/users/[id]/verify — admin marks a user's email as verified. */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  const { id } = await params;

  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, emailVerified: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (user.emailVerified) {
      return NextResponse.json({ id: user.id, emailVerified: user.emailVerified });
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { emailVerified: new Date() },
      select: { id: true, emailVerified: true },
    });
    await invalidateAuthTokens(id, "verify_email");

    await audit({
      actor: sessionActor(session),
      action: "user.email.verify_admin",
      targetUserId: id,
      entity: "User",
      entityId: id,
      details: { email: user.email },
      req,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Admin verify user error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
