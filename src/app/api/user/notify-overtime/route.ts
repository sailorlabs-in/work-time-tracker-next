import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendPush, workdayCompletePush } from "@/lib/vibe-server-client";

export async function POST() {
  const session = await auth();

  if (!session || !session.user || !session.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const targetUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, notificationsEnabled: true },
    });

    if (targetUser?.email && targetUser?.notificationsEnabled) {
      await sendPush([targetUser.email], workdayCompletePush());
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Failed to process overtime notification:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
