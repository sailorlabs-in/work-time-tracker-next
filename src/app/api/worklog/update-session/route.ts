import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  hoursBetween,
  isTodayInTz,
  rebuildTimerStateFromWorkLogs,
} from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z, zDateTime } from "@/lib/validation";
import { audit, diffFields, sessionActor } from "@/lib/audit";

const UpdateSessionSchema = z.object({
  logId: z.string().min(1, "Missing required fields"),
  newPunchIn: zDateTime,
  newPunchOut: zDateTime.nullable().optional(),
  // Accepted for compatibility but ignored: recomputed from the times.
  totalHours: z.number().nullable().optional(),
});

/** POST /api/worklog/update-session — edit one session's punch-in/punch-out. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, UpdateSessionSchema);
    if (!parsed.ok) return parsed.response;
    const { logId, newPunchIn } = parsed.data;
    const newPunchOut = parsed.data.newPunchOut ?? null;

    const existingLog = await prisma.workLog.findUnique({
      where: { id: logId },
    });

    if (!existingLog || existingLog.userId !== userId) {
      return NextResponse.json(
        { error: "Log not found or access denied" },
        { status: 404 },
      );
    }

    if (newPunchOut === null && existingLog.punchOut !== null) {
      return NextResponse.json(
        { error: "Cannot re-open a completed session" },
        { status: 400 },
      );
    }
    if (newPunchOut && newPunchOut.getTime() <= newPunchIn.getTime()) {
      return NextResponse.json(
        { error: "Punch-out must be after punch-in" },
        { status: 400 },
      );
    }

    const tz = await getUserTimeZone(userId);

    const log = await prisma.workLog.update({
      where: { id: logId },
      data: {
        punchIn: newPunchIn,
        punchOut: newPunchOut,
        date: dateKeyToDbDate(dateKeyInTz(newPunchIn, tz)),
        totalHours: newPunchOut ? hoursBetween(newPunchIn, newPunchOut) : null,
        status: newPunchOut ? "completed" : "active",
      },
    });

    if (isTodayInTz(existingLog.punchIn, tz) || isTodayInTz(newPunchIn, tz)) {
      await rebuildTimerStateFromWorkLogs(userId, tz);
    }

    await audit({
      actor: sessionActor(session),
      action: "worklog.update",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: logId,
      details: {
        date: dateKeyInTz(newPunchIn, tz),
        changes: diffFields(
          { punchIn: existingLog.punchIn, punchOut: existingLog.punchOut },
          { punchIn: log.punchIn, punchOut: log.punchOut },
        ),
      },
      req,
    });

    return NextResponse.json({ success: true, log });
  } catch (error) {
    console.error("Failed to update session:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
