import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  hoursBetween,
  isTodayInTz,
  rebuildTimerStateFromWorkLogs,
} from "@/lib/api-services";
import { dateKeyInTz, dayRangeInTz } from "@/lib/time";
import { parseJson, z, zDateTime } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

const AddBreakSchema = z
  .object({
    breakStart: zDateTime,
    breakEnd: zDateTime,
  })
  .refine((b) => b.breakStart.getTime() < b.breakEnd.getTime(), {
    message: "breakStart must be before breakEnd",
  });

/**
 * POST /api/worklog/add-break
 *
 * Inserts a historical break into the database by splitting the active work session.
 *
 * Before:  [active log: punchIn=A, punchOut=null]
 * After:   [completed log: punchIn=A, punchOut=breakStart]
 *          [new active log: punchIn=breakEnd, punchOut=null]
 *
 * This keeps the DB in perfect sync with the timer state, so the calendar
 * shows the break properly.
 *
 * If there is no active log (rare: e.g. a completed-day manual entry),
 * we instead look for the most recent completed log on the same day and
 * create two new completed logs surrounding the break.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, AddBreakSchema);
    if (!parsed.ok) return parsed.response;
    const { breakStart, breakEnd } = parsed.data;

    if (breakEnd.getTime() > Date.now()) {
      return NextResponse.json(
        { error: "breakEnd cannot be in the future" },
        { status: 400 },
      );
    }

    const tz = await getUserTimeZone(userId);
    const { start: dayStart } = dayRangeInTz(dateKeyInTz(breakStart, tz), tz);

    // The work log (started the same day, in the user's timezone) that
    // contains the break: punchIn strictly before breakStart and punchOut
    // either null (active) or strictly after breakEnd.
    const targetLog = await prisma.workLog.findFirst({
      where: {
        userId,
        punchIn: { gte: dayStart, lt: breakStart },
        OR: [
          { punchOut: null },
          { punchOut: { gt: breakEnd } },
        ],
      },
      orderBy: { punchIn: "desc" },
    });

    if (!targetLog) {
      return NextResponse.json(
        { error: "No overlapping work session found that day to add a break." },
        { status: 400 },
      );
    }

    const isCompleted = targetLog.status === "completed";
    const originalPunchOut = targetLog.punchOut;

    const [, createdLog] = await prisma.$transaction([
      // 1. Close/Update the target log to end at breakStart
      prisma.workLog.update({
        where: { id: targetLog.id },
        data: {
          punchOut: breakStart,
          totalHours: hoursBetween(targetLog.punchIn, breakStart),
          status: "completed",
        },
      }),
      // 2. Create a new log starting at breakEnd
      prisma.workLog.create({
        data: {
          userId,
          date: targetLog.date,
          punchIn: breakEnd,
          punchOut: originalPunchOut,
          totalHours: originalPunchOut ? hoursBetween(breakEnd, originalPunchOut) : null,
          status: isCompleted ? "completed" : "active",
        },
      }),
    ]);

    if (isTodayInTz(targetLog.punchIn, tz)) {
      await rebuildTimerStateFromWorkLogs(userId, tz);
    }

    await audit({
      actor: sessionActor(session),
      action: "break.add",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: targetLog.id,
      details: {
        date: dateKeyInTz(targetLog.punchIn, tz),
        breakStart: breakStart.toISOString(),
        breakEnd: breakEnd.toISOString(),
        newLogId: createdLog.id,
      },
      req,
    });

    return NextResponse.json({
      success: true,
      mode: isCompleted ? "split-completed" : "split-active",
    });
  } catch (error) {
    console.error("[add-break] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
