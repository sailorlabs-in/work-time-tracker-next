import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUserTimeZone, workLogDayWhere } from "@/lib/api-services";
import { dateKeyInTz } from "@/lib/time";

/**
 * DELETE /api/worklog/today
 * Deletes ALL work log entries for the authenticated user for today (in the
 * user's timezone), then clears the timer state from the backend as well.
 */
export async function DELETE() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const tz = await getUserTimeZone(userId);
    const todayKey = dateKeyInTz(Date.now(), tz);

    const [{ count }] = await prisma.$transaction([
      prisma.workLog.deleteMany({ where: workLogDayWhere(userId, todayKey, tz) }),
      // Also wipe the timer state so the dashboard resets
      prisma.timerState.deleteMany({ where: { userId } }),
    ]);

    return NextResponse.json({ success: true, deletedCount: count });
  } catch (error) {
    console.error("[today] clear error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
