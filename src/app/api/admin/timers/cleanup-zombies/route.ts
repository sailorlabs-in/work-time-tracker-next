import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hoursBetween } from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate, safeTimeZone, zonedTimeToUtc } from "@/lib/time";
import { z } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

const CleanupSchema = z.object({ userId: z.string().min(1).optional() });

/**
 * POST /api/admin/timers/cleanup-zombies
 *
 * Finds and fixes "zombie" sessions: completed workLogs whose punchOut falls
 * on a later calendar day than their punchIn (in the user's timezone). This
 * happens when the auto-close cron job was down and sessions were stopped
 * days later.
 *
 * Fix strategy: cap punchOut to 23:59:00 (user's timezone) of the session's
 * start day and recalculate totalHours.
 *
 * Optional body: { userId } — if provided, only fix sessions for that user.
 * If omitted, fixes all users (admin-only).
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Verify admin
    const callerUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isAdmin: true },
    });
    if (!callerUser?.isAdmin) {
      return NextResponse.json(
        { error: "Forbidden: admin access required" },
        { status: 403 },
      );
    }

    // Body is optional.
    const raw: unknown = await req.json().catch(() => ({}));
    const parsed = CleanupSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid userId" }, { status: 400 });
    }
    const targetUserId = parsed.data.userId;

    // Prisma can't compare two columns, so fetch completed sessions and
    // filter in JS by each user's timezone.
    const sessions = await prisma.workLog.findMany({
      where: {
        status: "completed",
        punchOut: { not: null },
        ...(targetUserId ? { userId: targetUserId } : {}),
      },
      select: {
        id: true,
        userId: true,
        punchIn: true,
        punchOut: true,
      },
    });

    const userIds = [...new Set(sessions.map((s) => s.userId))];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, timezone: true },
    });
    const tzByUser = new Map(users.map((u) => [u.id, safeTimeZone(u.timezone)]));

    const fixes: {
      id: string;
      userId: string;
      date: string;
      punchIn: Date;
      oldPunchOut: Date;
      newPunchOut: Date;
    }[] = [];

    for (const s of sessions) {
      if (!s.punchOut) continue;
      const tz = tzByUser.get(s.userId) ?? safeTimeZone(null);
      const startKey = dateKeyInTz(s.punchIn, tz);
      if (dateKeyInTz(s.punchOut, tz) === startKey) continue;

      const endOfDay = zonedTimeToUtc(startKey, tz, 23, 59, 0, 0);
      // Sessions starting in the last minute of the day can't be capped earlier.
      if (endOfDay <= s.punchIn) continue;

      fixes.push({
        id: s.id,
        userId: s.userId,
        date: startKey,
        punchIn: s.punchIn,
        oldPunchOut: s.punchOut,
        newPunchOut: endOfDay,
      });
    }

    if (fixes.length === 0) {
      return NextResponse.json({
        success: true,
        fixed: 0,
        message: "No zombie sessions found. Everything looks clean!",
      });
    }

    await prisma.$transaction(
      fixes.map((f) =>
        prisma.workLog.update({
          where: { id: f.id },
          data: {
            punchOut: f.newPunchOut,
            totalHours: hoursBetween(f.punchIn, f.newPunchOut),
            date: dateKeyToDbDate(f.date),
          },
        }),
      ),
    );

    const details = fixes.map((f) => ({
      id: f.id,
      userId: f.userId,
      date: f.date,
      oldPunchOut: f.oldPunchOut.toISOString(),
      newPunchOut: f.newPunchOut.toISOString(),
      newTotalHours: hoursBetween(f.punchIn, f.newPunchOut, 2),
    }));

    // One entry per affected user so it shows up in their history.
    const byUser = new Map<string, typeof details>();
    for (const d of details) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d]);
    for (const [uid, items] of byUser) {
      await audit({
        actor: sessionActor(session),
        action: "timer.cleanup_zombies",
        targetUserId: uid,
        entity: "WorkLog",
        details: {
          fixed: items.length,
          sessions: items.map(({ id, date, oldPunchOut, newPunchOut }) => ({ id, date, oldPunchOut, newPunchOut })),
        },
        req,
      });
    }

    return NextResponse.json({
      success: true,
      fixed: details.length,
      message: `Fixed ${details.length} zombie session${details.length > 1 ? "s" : ""}.`,
      details,
    });
  } catch (error) {
    console.error("[cleanup-zombies] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
