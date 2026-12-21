import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { vibeServerClient } from "@/lib/vibe-server-client";
import { formatShortTime } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";

const DAY_MS = 24 * 3_600_000;
const ProgressSchema = z.object({
  completedMs: z.number().finite().min(0).max(DAY_MS),
  remainingMs: z.number().finite().min(-DAY_MS).max(DAY_MS),
});

export async function POST(request: Request) {
  const session = await auth();

  if (!session || !session.user || !session.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const parsed = await parseJson(request, ProgressSchema);
    if (!parsed.ok) return parsed.response;
    const { completedMs, remainingMs } = parsed.data;

    const targetUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, notificationsEnabled: true, notifyConstant: true },
    });

    if (targetUser?.email && targetUser?.notificationsEnabled && targetUser?.notifyConstant) {
      if (vibeServerClient) {
        const completedStr = formatShortTime(completedMs);
        const remainingStr = formatShortTime(remainingMs);
        await vibeServerClient.notification({
          notificationData: {
            title: "Work Tracker Progress",
            body: `You have completed ${completedStr}, ${remainingStr} left.`,
          },
          externalUsers: [targetUser.email],
        });
      }
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Failed to process progress notification:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
