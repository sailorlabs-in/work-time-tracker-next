import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  getWorkLogs,
  hoursBetween,
  noteDateRange,
  rebuildTimerStateFromWorkLogs,
  resolveEffectiveUserId,
  workLogDayWhere,
} from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate, dayRangeInTz } from "@/lib/time";
import { parseJson, z, zDateKey, zDateTime } from "@/lib/validation";
import { audit, sessionActor, sessionSummary } from "@/lib/audit";

const MAX_SESSION_MS = 24 * 3_600_000;
/** Allowed clock skew for "not in the future" checks. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;
/** A repeated punch-in within this window is treated as a retry (idempotent). */
const DUPLICATE_PUNCH_IN_MS = 5_000;

/**
 * GET /api/worklog?startDate=&endDate=
 * Calendar events + day notes. Without a range only the last 62 days are
 * returned (DEFAULT_HISTORY_DAYS) — clients should always send a range.
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;

    for (const v of [startDate, endDate]) {
      if (v && isNaN(new Date(v).getTime())) {
        return NextResponse.json({ error: "Invalid startDate/endDate" }, { status: 400 });
      }
    }

    const { start, end } = noteDateRange(startDate, endDate);
    const [events, notes] = await Promise.all([
      getWorkLogs(session.user.id, startDate, endDate),
      prisma.dayNote.findMany({
        where: { userId: session.user.id, date: { gte: start, lte: end } },
        orderBy: { date: "desc" },
      }),
    ]);

    return NextResponse.json({ events, notes });
  } catch (error) {
    console.error("Fetch logs error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

const BulkSessionSchema = z
  .object({
    punchIn: zDateTime,
    punchOut: zDateTime,
    // Ignored — recomputed from punchIn/punchOut. Accepted for compatibility.
    totalHours: z.number().optional(),
  })
  .refine((s) => s.punchOut.getTime() > s.punchIn.getTime(), {
    message: "punchOut must be after punchIn",
  })
  .refine((s) => s.punchOut.getTime() - s.punchIn.getTime() <= MAX_SESSION_MS, {
    message: "A session cannot be longer than 24 hours",
  });

const WorklogPostSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("bulk"),
    date: zDateKey,
    sessions: z.array(BulkSessionSchema).min(1, "No sessions provided").max(50),
    replaceExisting: z.boolean().optional(),
    targetUserId: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal("punch-in"),
    time: zDateTime,
    // Ignored — the day is derived from `time` in the user's timezone.
    date: z.string().optional(),
    totalHours: z.unknown().optional(),
  }),
  z.object({
    type: z.literal("punch-out"),
    time: zDateTime,
    date: z.string().optional(),
    // Ignored — the client sends the day's running total ("7h 5m"), not this
    // session's duration. totalHours is recomputed from punchIn/punchOut.
    totalHours: z.unknown().optional(),
  }),
]);

/**
 * POST /api/worklog
 *  - { type: "punch-in",  time }            → 201 new active log
 *        200 with the existing log when an identical punch-in (±5 s) is retried
 *        409 { error, activeLog } when another session is already running
 *  - { type: "punch-out", time }            → 200 closed log | 404 | 400
 *  - { type: "bulk", date, sessions[], replaceExisting?, targetUserId? } → 201 logs[]
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, WorklogPostSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const nowMs = Date.now();

    // ── Bulk: create multiple completed sessions (manual day entry) ──
    if (body.type === "bulk") {
      const effectiveUserId = await resolveEffectiveUserId(session.user.id, body.targetUserId);
      if (!effectiveUserId) {
        return NextResponse.json(
          { error: "Forbidden: admin access required" },
          { status: 403 },
        );
      }

      const tz = await getUserTimeZone(effectiveUserId);
      const bulkDate = body.date;
      const isToday = bulkDate === dateKeyInTz(nowMs, tz);

      // Sessions must be roughly on the requested day and must not overlap.
      const { start: dayStart, end: dayEnd } = dayRangeInTz(bulkDate, tz);
      const sessions = [...body.sessions].sort(
        (a, b) => a.punchIn.getTime() - b.punchIn.getTime(),
      );
      for (let i = 0; i < sessions.length; i++) {
        const s = sessions[i];
        if (
          s.punchIn.getTime() < dayStart.getTime() - MAX_SESSION_MS ||
          s.punchIn.getTime() > dayEnd.getTime() + MAX_SESSION_MS
        ) {
          return NextResponse.json(
            { error: `Session ${i + 1} is not on ${bulkDate}` },
            { status: 400 },
          );
        }
        if (s.punchOut.getTime() > nowMs + FUTURE_TOLERANCE_MS) {
          return NextResponse.json(
            { error: `Session ${i + 1} ends in the future` },
            { status: 400 },
          );
        }
        if (i > 0 && s.punchIn.getTime() < sessions[i - 1].punchOut.getTime()) {
          return NextResponse.json(
            { error: `Session ${i + 1} overlaps with session ${i}` },
            { status: 400 },
          );
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const replaceWhere: Prisma.WorkLogWhereInput = {
          ...workLogDayWhere(effectiveUserId, bulkDate, tz),
          // Never delete the session the live timer is running on.
          ...(isToday ? { status: { not: "active" } } : {}),
        };
        const replaced = body.replaceExisting
          ? await tx.workLog.findMany({
              where: replaceWhere,
              select: { id: true, punchIn: true, punchOut: true },
              orderBy: { punchIn: "asc" },
            })
          : [];
        if (body.replaceExisting) {
          await tx.workLog.deleteMany({ where: replaceWhere });
        }

        const created = [];
        for (const s of sessions) {
          created.push(
            await tx.workLog.create({
              data: {
                userId: effectiveUserId,
                date: dateKeyToDbDate(bulkDate),
                punchIn: s.punchIn,
                punchOut: s.punchOut,
                totalHours: hoursBetween(s.punchIn, s.punchOut),
                status: "completed",
              },
            }),
          );
        }

        if (isToday) await rebuildTimerStateFromWorkLogs(effectiveUserId, tz, tx);
        return { created, replaced };
      });

      await audit({
        actor: sessionActor(session),
        action: body.replaceExisting ? "worklog.bulk_replace" : "worklog.bulk_create",
        targetUserId: effectiveUserId,
        entity: "WorkLog",
        details: {
          date: bulkDate,
          before: result.replaced.map(sessionSummary),
          after: result.created.map(sessionSummary),
        },
        req,
      });

      return NextResponse.json(result.created, { status: 201 });
    }

    const userId = session.user.id;

    if (body.type === "punch-in") {
      const punchIn = body.time;
      if (punchIn.getTime() > nowMs + FUTURE_TOLERANCE_MS) {
        return NextResponse.json({ error: "Punch-in cannot be in the future" }, { status: 400 });
      }

      const tz = await getUserTimeZone(userId);
      const existingActive = await prisma.workLog.findFirst({
        where: { userId, punchOut: null },
        orderBy: { punchIn: "desc" },
      });

      if (existingActive) {
        if (Math.abs(existingActive.punchIn.getTime() - punchIn.getTime()) <= DUPLICATE_PUNCH_IN_MS) {
          // Retried request (e.g. offline queue replay) — idempotent.
          return NextResponse.json(existingActive, { status: 200 });
        }
        return NextResponse.json(
          {
            error:
              "Another work session is already running. Punch out (or terminate the previous session) before punching in again.",
            code: "ACTIVE_SESSION_EXISTS",
            activeLog: { id: existingActive.id, punchIn: existingActive.punchIn.toISOString() },
          },
          { status: 409 },
        );
      }

      const log = await prisma.workLog.create({
        data: {
          userId,
          date: dateKeyToDbDate(dateKeyInTz(punchIn, tz)),
          punchIn,
          status: "active",
        },
      });
      return NextResponse.json(log, { status: 201 });
    }

    // punch-out
    const activeLog = await prisma.workLog.findFirst({
      where: {
        userId,
        status: "active",
        punchOut: null,
      },
      orderBy: { punchIn: "desc" },
    });

    if (!activeLog) {
      return NextResponse.json(
        { error: "No active punch-in found" },
        { status: 404 },
      );
    }

    const punchOutTime = body.time;
    if (punchOutTime.getTime() < activeLog.punchIn.getTime()) {
      return NextResponse.json(
        { error: "Punch-out cannot be before the session's punch-in" },
        { status: 400 },
      );
    }
    if (punchOutTime.getTime() > nowMs + FUTURE_TOLERANCE_MS) {
      return NextResponse.json({ error: "Punch-out cannot be in the future" }, { status: 400 });
    }

    const log = await prisma.workLog.update({
      where: { id: activeLog.id },
      data: {
        punchOut: punchOutTime,
        totalHours: hoursBetween(activeLog.punchIn, punchOutTime),
        status: "completed",
      },
    });

    return NextResponse.json(log);
  } catch (error) {
    console.error("Log error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
