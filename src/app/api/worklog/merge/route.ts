import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  hoursBetween,
  isTodayInTz,
  rebuildTimerStateFromWorkLogs,
} from "@/lib/api-services";
import { parseJson, z } from "@/lib/validation";
import { audit, sessionActor, sessionSummary } from "@/lib/audit";
import { dateKeyInTz } from "@/lib/time";

const MergeSchema = z.object({
  previousLogId: z.string().min(1, "Missing log IDs"),
  nextLogId: z.string().min(1, "Missing log IDs"),
});

/** POST /api/worklog/merge — merge nextLog into previousLog (removes the break between them). */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, MergeSchema);
    if (!parsed.ok) return parsed.response;
    const { previousLogId, nextLogId } = parsed.data;

    if (previousLogId === nextLogId) {
      return NextResponse.json({ error: "Cannot merge a log with itself" }, { status: 400 });
    }

    // Fetch both logs to verify ownership and data
    const [prevLog, nextLog] = await Promise.all([
      prisma.workLog.findUnique({ where: { id: previousLogId } }),
      prisma.workLog.findUnique({ where: { id: nextLogId } }),
    ]);

    if (!prevLog || !nextLog || prevLog.userId !== userId || nextLog.userId !== userId) {
      return NextResponse.json({ error: "Logs not found" }, { status: 404 });
    }

    if (nextLog.punchIn.getTime() <= prevLog.punchIn.getTime()) {
      return NextResponse.json(
        { error: "previousLogId must start before nextLogId" },
        { status: 400 },
      );
    }

    // New punchOut for prevLog is nextLog.punchOut (null if nextLog is still running)
    const newPunchOut = nextLog.punchOut;
    const newStatus = nextLog.status === "active" ? "active" : prevLog.status;
    const mergedNotes =
      [prevLog.notes, nextLog.notes].filter((n): n is string => Boolean(n && n.trim())).join("\n") || null;

    await prisma.$transaction([
      prisma.workLog.update({
        where: { id: previousLogId },
        data: {
          punchOut: newPunchOut,
          totalHours: newPunchOut ? hoursBetween(prevLog.punchIn, newPunchOut) : null,
          status: newStatus,
          notes: mergedNotes,
        },
      }),
      prisma.workLog.delete({
        where: { id: nextLogId },
      }),
    ]);

    const tz = await getUserTimeZone(userId);
    if (isTodayInTz(prevLog.punchIn, tz) || isTodayInTz(nextLog.punchIn, tz)) {
      await rebuildTimerStateFromWorkLogs(userId, tz);
    }

    await audit({
      actor: sessionActor(session),
      action: "session.merge",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: previousLogId,
      details: {
        date: dateKeyInTz(prevLog.punchIn, tz),
        before: [sessionSummary(prevLog), sessionSummary(nextLog)],
        after: sessionSummary({ id: previousLogId, punchIn: prevLog.punchIn, punchOut: newPunchOut }),
      },
      req,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Merge logs error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
