import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  rebuildTimerStateFromWorkLogs,
  resolveEffectiveUserId,
  workLogDayWhere,
} from "@/lib/api-services";
import { dateKeyInTz } from "@/lib/time";
import { parseJson, z, zDateKey } from "@/lib/validation";
import { audit, sessionActor, sessionSummary } from "@/lib/audit";
import type { Prisma } from "@prisma/client";

const DeleteSessionSchema = z.object({
  action: z.literal("clear-day", { error: "Invalid action. Use 'clear-day'." }),
  date: zDateKey,
  // Ignored: "today" is decided server-side in the user's timezone.
  isToday: z.boolean().optional(),
  targetUserId: z.string().min(1).optional(),
});

/**
 * POST /api/worklog/delete-session  { action: "clear-day", date, targetUserId? }
 *
 * Clears a day's records from the calendar. For today the running session is
 * kept and the live timer state is rebuilt from what remains.
 * Supports optional `targetUserId` for admin acting on behalf of another user.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, DeleteSessionSchema);
    if (!parsed.ok) return parsed.response;
    const { date, targetUserId } = parsed.data;

    const effectiveUserId = await resolveEffectiveUserId(session.user.id, targetUserId);
    if (!effectiveUserId) {
      return NextResponse.json(
        { error: "Forbidden: admin access required" },
        { status: 403 },
      );
    }

    const tz = await getUserTimeZone(effectiveUserId);
    const isToday = date === dateKeyInTz(Date.now(), tz);

    const where: Prisma.WorkLogWhereInput = {
      ...workLogDayWhere(effectiveUserId, date, tz),
      ...(isToday ? { status: { not: "active" } } : {}),
    };
    const before = await prisma.workLog.findMany({
      where,
      select: { id: true, punchIn: true, punchOut: true },
      orderBy: { punchIn: "asc" },
    });
    const { count } = await prisma.workLog.deleteMany({ where });

    if (isToday) {
      await rebuildTimerStateFromWorkLogs(effectiveUserId, tz);
    } else {
      const timerState = await prisma.timerState.findUnique({
        where: { userId: effectiveUserId },
        select: { startTime: true },
      });
      if (timerState?.startTime && dateKeyInTz(Number(timerState.startTime), tz) === date) {
        await prisma.timerState.deleteMany({ where: { userId: effectiveUserId } });
      }
    }

    await audit({
      actor: sessionActor(session),
      action: "day.clear",
      targetUserId: effectiveUserId,
      entity: "WorkLog",
      details: { date, deletedCount: count, before: before.map(sessionSummary) },
      req,
    });

    return NextResponse.json({ success: true, deletedCount: count });
  } catch (error) {
    console.error("[delete-session] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
