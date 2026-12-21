import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUserTimeZone, hoursBetween } from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z, zDateTime } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

const FUTURE_TOLERANCE_MS = 5 * 60_000;

const TerminateSchema = z.object({ endTime: zDateTime });

/**
 * POST /api/worklog/terminate-previous
 * Terminates an active (overnight/stale) work log session with a user-specified end time.
 * Expects: { endTime: string } — ISO date string for the punch-out time.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, TerminateSchema);
    if (!parsed.ok) return parsed.response;
    const punchOutTime = parsed.data.endTime;

    if (punchOutTime.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
      return NextResponse.json(
        { error: "End time cannot be in the future" },
        { status: 400 },
      );
    }

    // Find the active work log (no punchOut)
    const activeLog = await prisma.workLog.findFirst({
      where: {
        userId,
        status: "active",
        punchOut: null,
      },
      orderBy: { punchIn: "desc" },
    });

    if (!activeLog) {
      // No active DB session, but still clear the timer state
      await prisma.timerState.deleteMany({
        where: { userId },
      });
      return NextResponse.json({
        success: true,
        message: "No active DB session found, but timer state was cleared.",
      });
    }

    // Validate: punchOut must be after punchIn
    if (punchOutTime <= activeLog.punchIn) {
      return NextResponse.json(
        { error: "End time must be after the session start time" },
        { status: 400 },
      );
    }

    const tz = await getUserTimeZone(userId);

    const [updatedLog] = await prisma.$transaction([
      prisma.workLog.update({
        where: { id: activeLog.id },
        data: {
          punchOut: punchOutTime,
          totalHours: hoursBetween(activeLog.punchIn, punchOutTime),
          status: "completed",
          // The session belongs to the day it started on (user's timezone).
          date: dateKeyToDbDate(dateKeyInTz(activeLog.punchIn, tz)),
        },
      }),
      // Also clear the timer state
      prisma.timerState.deleteMany({
        where: { userId },
      }),
    ]);

    await audit({
      actor: sessionActor(session),
      action: "session.terminate",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: activeLog.id,
      details: {
        date: dateKeyInTz(activeLog.punchIn, tz),
        punchIn: activeLog.punchIn.toISOString(),
        punchOut: punchOutTime.toISOString(),
      },
      req,
    });

    return NextResponse.json({
      success: true,
      log: updatedLog,
    });
  } catch (error) {
    console.error("[terminate-previous] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
