import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUserTimeZone, hoursBetween, workLogDayWhere } from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";

const SyncSchema = z.object({
  logs: z
    .array(z.object({ type: z.string().max(50), time: z.number().finite().nonnegative() }))
    .max(500),
});

/**
 * POST /api/worklog/today/sync  { logs: TimerLog[] }
 * Replaces one day's WorkLog rows with the sessions described by the live
 * timer's logs. The day is the one the logs belong to (user's timezone), so a
 * stale request replayed from the offline queue the next morning can't wipe
 * the new day; with no logs it is "today".
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, SyncSchema);
    if (!parsed.ok) return parsed.response;
    const { logs } = parsed.data;

    const tz = await getUserTimeZone(userId);
    const sorted = [...logs].sort((a, b) => a.time - b.time);
    const dayKey = dateKeyInTz(sorted.length > 0 ? sorted[0].time : Date.now(), tz);

    // Build session pairs from logs
    const sessions: { punchIn: Date; punchOut: Date | null }[] = [];
    let currentIn: Date | null = null;

    for (const log of sorted) {
      if (log.type === "Start" || log.type === "Punch In (Work)") {
        currentIn = new Date(log.time);
      } else if (log.type === "Punch Out (Break)" && currentIn !== null) {
        sessions.push({ punchIn: currentIn, punchOut: new Date(log.time) });
        currentIn = null;
      }
    }

    // If there's a trailing punch-in, it's an active session
    if (currentIn !== null) {
      sessions.push({ punchIn: currentIn, punchOut: null });
    }

    const dayWhere = workLogDayWhere(userId, dayKey, tz);

    const count = await prisma.$transaction(async (tx) => {
      // Keep per-session notes across the delete/recreate (matched on punchIn).
      const existing = await tx.workLog.findMany({
        where: { ...dayWhere, notes: { not: null } },
        select: { punchIn: true, notes: true },
      });
      const notesByPunchIn = new Map(existing.map((r) => [r.punchIn.getTime(), r.notes]));

      await tx.workLog.deleteMany({ where: dayWhere });

      if (sessions.length > 0) {
        await tx.workLog.createMany({
          data: sessions.map((s) => ({
            userId,
            date: dateKeyToDbDate(dayKey),
            punchIn: s.punchIn,
            punchOut: s.punchOut,
            totalHours: s.punchOut ? hoursBetween(s.punchIn, s.punchOut) : null,
            status: s.punchOut ? "completed" : "active",
            notes: notesByPunchIn.get(s.punchIn.getTime()) ?? null,
          })),
        });
      }
      return sessions.length;
    });

    return NextResponse.json({ success: true, count });
  } catch (error) {
    console.error("[sync] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
