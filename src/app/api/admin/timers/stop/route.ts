import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hoursBetween } from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate, safeTimeZone, zonedTimeToUtc } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

const StopSchema = z.object({ userId: z.string().min(1, "userId is required") });

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

/** 23:59:00 of the calendar day (in `tz`) that `moment` falls on. */
function endOfStartDay(moment: Date, tz: string): Date {
  return zonedTimeToUtc(dateKeyInTz(moment, tz), tz, 23, 59, 0, 0);
}

/**
 * POST /api/admin/timers/stop
 * Allows an admin to stop a user's running timer.
 *  - running ≥ 12 h: the open entry is stopped at 23:59:00 (user's timezone)
 *    of the day it started on;
 *  - otherwise: stopped now.
 *
 * Body: { userId: string }
 */
export async function POST(req: Request) {
  try {
    const session = await auth();

    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const parsed = await parseJson(req, StopSchema);
    if (!parsed.ok) return parsed.response;
    const { userId } = parsed.data;

    // 1. Fetch user, timerState, and any active worklog
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        timezone: true,
        timerState: {
          select: {
            id: true,
            isActive: true,
            startTime: true,
            status: true,
            lastStatusChange: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const tz = safeTimeZone(user.timezone);
    const timerState = user.timerState;
    const activeLog = await prisma.workLog.findFirst({
      where: { userId, status: "active", punchOut: null },
      orderBy: { punchIn: "desc" },
    });

    const isTimerActive = Boolean(timerState?.isActive || activeLog);
    if (!isTimerActive) {
      return NextResponse.json(
        { error: "This user does not have an active running timer." },
        { status: 400 },
      );
    }

    // 2. Determine when the timer first started
    const now = Date.now();
    let startMs: number;
    if (timerState?.startTime) {
      startMs = Number(timerState.startTime);
    } else if (activeLog) {
      startMs = activeLog.punchIn.getTime();
    } else {
      startMs = now;
    }

    // 3. Determine if timer exceeded 12 hours
    const isOver12h = now - startMs >= TWELVE_HOURS_MS;
    const startDayKey = dateKeyInTz(startMs, tz);

    let punchOutTime: Date;

    if (isOver12h) {
      // 4a. Stop on the calendar day where the timer started, at 23:59:00 (user tz)
      punchOutTime = endOfStartDay(new Date(startMs), tz);

      // Safeguard: the open entry may have started later than the timer.
      if (activeLog && punchOutTime <= activeLog.punchIn) {
        const alt = endOfStartDay(activeLog.punchIn, tz);
        punchOutTime = alt > activeLog.punchIn ? alt : new Date(activeLog.punchIn.getTime() + 60 * 1000);
      }
    } else {
      // 4b. Not over 12 hours: stop at the exact time the admin clicked stop
      punchOutTime = new Date(now);

      if (activeLog && punchOutTime <= activeLog.punchIn) {
        punchOutTime = new Date(activeLog.punchIn.getTime() + 60 * 1000);
      }
    }

    await prisma.$transaction(async (tx) => {
      // 5. Close the open entry, or create one when only the timer state existed
      if (activeLog) {
        await tx.workLog.update({
          where: { id: activeLog.id },
          data: {
            punchOut: punchOutTime,
            totalHours: hoursBetween(activeLog.punchIn, punchOutTime),
            status: "completed",
          },
        });
      } else if (timerState?.status === "working") {
        // Only the current working stretch is missing from the DB.
        const punchInTime = new Date(
          timerState.lastStatusChange ? Number(timerState.lastStatusChange) : startMs,
        );
        if (punchOutTime > punchInTime) {
          await tx.workLog.create({
            data: {
              userId,
              date: dateKeyToDbDate(dateKeyInTz(punchInTime, tz)),
              punchIn: punchInTime,
              punchOut: punchOutTime,
              totalHours: hoursBetween(punchInTime, punchOutTime),
              status: "completed",
            },
          });
        }
      }

      // 6. Delete the user's active timer state
      await tx.timerState.deleteMany({ where: { userId } });

      // 7. Record autoStoppedAt timestamp on the user
      await tx.user.update({
        where: { id: userId },
        data: { autoStoppedAt: new Date() },
        select: { id: true },
      });
    });

    await audit({
      actor: sessionActor(session),
      action: "timer.admin_stop",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: activeLog?.id,
      details: {
        startDay: startDayKey,
        startedAt: new Date(startMs).toISOString(),
        punchOut: punchOutTime.toISOString(),
        isOver12h,
      },
      req,
    });

    const message = isOver12h
      ? `Timer stopped on start day (${startDayKey}) at 23:59:00 (${tz})`
      : `Timer stopped at current time (${punchOutTime.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: tz })})`;

    return NextResponse.json({
      success: true,
      message,
      isOver12h,
      startDay: startDayKey,
      punchOut: punchOutTime.toISOString(),
    });
  } catch (error) {
    console.error("Failed to stop user timer (admin):", error);
    return NextResponse.json(
      { error: "Failed to stop user timer" },
      { status: 500 },
    );
  }
}
