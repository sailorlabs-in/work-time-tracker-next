/**
 * POST /api/cron/auto-stop
 *
 * SCHEDULE: call this HOURLY (e.g. "5 * * * *"). It is idempotent and
 * timezone-aware: each run stops only the timers that are due in their
 * owner's timezone. It still works when called once a day at 23:59 IST
 * (the legacy schedule) for users in IST.
 *
 * A running timer is stopped when, in the user's timezone (User.timezone),
 *  - it started on a calendar day earlier than the user's current day, or
 *  - the user's local time is already >= 23:59.
 * The open WorkLog row is closed at 23:59:00 of the day it started on, the
 * TimerState is deleted and User.autoStoppedAt is set for the next-morning
 * "forgotten timer" reminder.
 *
 * Open WorkLog rows from earlier days that have no running timer (orphans,
 * e.g. from a lost punch-out) are closed the same way, without a reminder.
 *
 * Secured by: Authorization: Bearer <CRON_SECRET>
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isCronAuthorized } from "@/lib/cronAuth";
import { hoursBetween } from "@/lib/api-services";
import { audit } from "@/lib/audit";
import {
  dateKeyInTz,
  dateKeyToDbDate,
  formatShortTime,
  minutesOfDayInTz,
  safeTimeZone,
  zonedTimeToUtc,
} from "@/lib/time";

const LAST_MINUTE_OF_DAY = 23 * 60 + 59;

/** 23:59:00 (user tz) of the day `punchIn` falls on, clamped to [punchIn, now]. */
function closingTimeFor(punchIn: Date, tz: string, now: Date): Date {
  const eod = zonedTimeToUtc(dateKeyInTz(punchIn, tz), tz, 23, 59, 0, 0);
  const capped = eod > now ? now : eod;
  return capped > punchIn ? capped : punchIn;
}

export async function POST(req: Request) {
  // 1. Auth check
  if (!isCronAuthorized(req, { route: "cron/auto-stop" })) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const nowMs = now.getTime();

  try {
    const results = {
      checked: 0,
      stopped: 0,
      orphansClosed: 0,
      errors: 0,
      userIds: [] as string[],
    };

    // 2. Running timers
    const activeTimers = await prisma.timerState.findMany({
      where: { isActive: true },
      include: { user: { select: { timezone: true } } },
    });

    for (const timer of activeTimers) {
      results.checked++;
      try {
        const userId = timer.userId;
        const tz = safeTimeZone(timer.user.timezone);
        const todayKey = dateKeyInTz(nowMs, tz);
        const startMs = timer.startTime ? Number(timer.startTime) : null;
        const startKey = startMs !== null ? dateKeyInTz(startMs, tz) : todayKey;

        const isDue = startKey < todayKey || minutesOfDayInTz(nowMs, tz) >= LAST_MINUTE_OF_DAY;
        if (!isDue) continue;

        // 23:59:00 of the timer's start day (user tz), never in the future.
        let punchOutTime = zonedTimeToUtc(startKey, tz, 23, 59, 0, 0);
        if (punchOutTime.getTime() > nowMs) punchOutTime = now;

        // For logging only
        let totalWorkMs = Number(timer.accumulatedWorkMs);
        if (timer.status === "working" && timer.lastStatusChange) {
          totalWorkMs += Math.max(0, punchOutTime.getTime() - Number(timer.lastStatusChange));
        }

        await prisma.$transaction(async (tx) => {
          // 3a. Close open WorkLog rows (normally at most one)
          const openLogs = await tx.workLog.findMany({
            where: { userId, punchOut: null },
            orderBy: { punchIn: "asc" },
          });
          for (const log of openLogs) {
            const out =
              dateKeyInTz(log.punchIn, tz) === startKey && punchOutTime > log.punchIn
                ? punchOutTime
                : closingTimeFor(log.punchIn, tz, now);
            await tx.workLog.update({
              where: { id: log.id },
              data: {
                punchOut: out,
                totalHours: hoursBetween(log.punchIn, out),
                status: "completed",
              },
            });
          }

          // 3b. Delete timer state (stops the timer). deleteMany keeps the
          // run idempotent if a concurrent run already removed it.
          await tx.timerState.deleteMany({ where: { id: timer.id } });

          // 3c. Mark user with autoStoppedAt for the morning reminder
          await tx.user.update({
            where: { id: userId },
            data: { autoStoppedAt: now },
            select: { id: true },
          });
        });

        results.stopped++;
        results.userIds.push(userId);

        await audit({
          actor: null, // system / cron
          action: "timer.auto_stop",
          targetUserId: userId,
          entity: "TimerState",
          details: { startDay: startKey, punchOut: punchOutTime.toISOString(), timezone: tz },
        });

        console.log(
          `[cron/auto-stop] Stopped timer for user ${userId} (${tz}, started ${startKey}). Total work: ${formatShortTime(totalWorkMs)}.`,
        );
      } catch (err) {
        console.error(`[cron/auto-stop] Error stopping timer ${timer.id}:`, err);
        results.errors++;
      }
    }

    // 4. Orphan open rows from earlier days without a running timer
    const openRows = await prisma.workLog.findMany({
      where: {
        punchOut: null,
        user: {
          OR: [{ timerState: { is: null } }, { timerState: { is: { isActive: false } } }],
        },
      },
      include: { user: { select: { timezone: true } } },
    });

    for (const log of openRows) {
      try {
        const tz = safeTimeZone(log.user.timezone);
        if (dateKeyInTz(log.punchIn, tz) >= dateKeyInTz(nowMs, tz)) continue;
        const out = closingTimeFor(log.punchIn, tz, now);
        await prisma.workLog.updateMany({
          where: { id: log.id, punchOut: null },
          data: {
            punchOut: out,
            totalHours: hoursBetween(log.punchIn, out),
            status: "completed",
            date: dateKeyToDbDate(dateKeyInTz(log.punchIn, tz)),
          },
        });
        results.orphansClosed++;
      } catch (err) {
        console.error(`[cron/auto-stop] Error closing orphan log ${log.id}:`, err);
        results.errors++;
      }
    }

    return NextResponse.json({ success: true, ...results });
  } catch (error) {
    console.error("[cron/auto-stop] Fatal error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
