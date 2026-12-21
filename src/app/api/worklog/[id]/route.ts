import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserTimeZone,
  hoursBetween,
  isTodayInTz,
  rebuildTimerStateFromWorkLogs,
  resolveEffectiveUserId,
} from "@/lib/api-services";
import { dateKeyInTz, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z, zDateTime } from "@/lib/validation";
import { audit, diffFields, sessionActor, sessionSummary } from "@/lib/audit";

// Only these fields may be edited. Anything else (userId, status, id, …) is
// rejected so a caller can't move a log into another account.
const PatchSchema = z
  .object({
    punchIn: zDateTime.optional(),
    punchOut: zDateTime.nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    breakMinutes: z.number().int().min(0).max(1440).optional(),
    // Accepted for compatibility but ignored: recomputed from punchIn/punchOut.
    totalHours: z.number().nonnegative().nullable().optional(),
    // Admins may edit another user's log.
    targetUserId: z.string().min(1).max(100).optional(),
  })
  .strict();

const zTargetUserId = z.string().min(1).max(100);

/** `?targetUserId=` from the query string (validated), or undefined. */
function queryTargetUserId(req: Request): string | undefined | null {
  const raw = new URL(req.url).searchParams.get("targetUserId");
  if (raw === null || raw === "") return undefined;
  const parsed = zTargetUserId.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Optional JSON body `{ targetUserId }` on DELETE (bodies on DELETE are best effort). */
async function bodyTargetUserId(req: Request): Promise<string | undefined | null> {
  let raw: unknown;
  try {
    const text = await req.text();
    if (!text.trim()) return undefined;
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = z.object({ targetUserId: zTargetUserId.optional() }).safeParse(raw);
  return parsed.success ? parsed.data.targetUserId : null;
}

const forbidden = () =>
  NextResponse.json({ error: "Forbidden: admin access required" }, { status: 403 });

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const queryTarget = queryTargetUserId(req);
    if (queryTarget === null) {
      return NextResponse.json({ error: "Invalid targetUserId" }, { status: 400 });
    }
    const parsed = await parseJson(req, PatchSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const userId = await resolveEffectiveUserId(session.user.id, body.targetUserId ?? queryTarget);
    if (!userId) return forbidden();

    const log = await prisma.workLog.findUnique({ where: { id } });
    if (!log || log.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const punchIn = body.punchIn ?? log.punchIn;
    const punchOut = body.punchOut !== undefined ? body.punchOut : log.punchOut;

    if (punchOut === null && log.punchOut !== null) {
      return NextResponse.json(
        { error: "Cannot re-open a completed session" },
        { status: 400 },
      );
    }
    if (punchOut && punchOut.getTime() <= punchIn.getTime()) {
      return NextResponse.json(
        { error: "punchOut must be after punchIn" },
        { status: 400 },
      );
    }

    const tz = await getUserTimeZone(userId);
    const timesChanged = body.punchIn !== undefined || body.punchOut !== undefined;

    const updated = await prisma.workLog.update({
      where: { id },
      data: {
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.breakMinutes !== undefined ? { breakMinutes: body.breakMinutes } : {}),
        ...(timesChanged
          ? {
              punchIn,
              punchOut,
              date: dateKeyToDbDate(dateKeyInTz(punchIn, tz)),
              totalHours: punchOut ? hoursBetween(punchIn, punchOut) : null,
              status: punchOut ? "completed" : "active",
            }
          : {}),
      },
    });

    if (timesChanged && (isTodayInTz(log.punchIn, tz) || isTodayInTz(punchIn, tz))) {
      await rebuildTimerStateFromWorkLogs(userId, tz);
    }

    const changes = diffFields(
      { punchIn: log.punchIn, punchOut: log.punchOut, notes: log.notes, breakMinutes: log.breakMinutes },
      { punchIn: updated.punchIn, punchOut: updated.punchOut, notes: updated.notes, breakMinutes: updated.breakMinutes },
    );
    if (Object.keys(changes).length > 0) {
      await audit({
        actor: sessionActor(session),
        action: "worklog.update",
        targetUserId: userId,
        entity: "WorkLog",
        entityId: id,
        details: { date: dateKeyInTz(updated.punchIn, tz), changes },
        req,
      });
    }

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Update log error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const queryTarget = queryTargetUserId(req);
    const bodyTarget = queryTarget === undefined ? await bodyTargetUserId(req) : undefined;
    if (queryTarget === null || bodyTarget === null) {
      return NextResponse.json({ error: "Invalid targetUserId" }, { status: 400 });
    }

    const userId = await resolveEffectiveUserId(session.user.id, queryTarget ?? bodyTarget);
    if (!userId) return forbidden();

    const log = await prisma.workLog.findUnique({ where: { id } });
    if (!log || log.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.workLog.delete({ where: { id } });

    const tz = await getUserTimeZone(userId);
    if (isTodayInTz(log.punchIn, tz)) {
      await rebuildTimerStateFromWorkLogs(userId, tz);
    }

    await audit({
      actor: sessionActor(session),
      action: "worklog.delete",
      targetUserId: userId,
      entity: "WorkLog",
      entityId: id,
      details: { date: dateKeyInTz(log.punchIn, tz), before: sessionSummary(log) },
      req,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete log error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
