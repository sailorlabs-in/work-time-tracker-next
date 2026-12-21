import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUserTimeZone, resolveEffectiveUserId } from "@/lib/api-services";
import { LeaveInputSchema, leaveAuditDetails, overlapResponse, serializeLeave } from "@/lib/leaveApi";
import { audit, sessionActor } from "@/lib/audit";
import { addDaysToKey, dateKeyInTz, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z, zDateKey } from "@/lib/validation";

const DEFAULT_LOOKBACK_DAYS = 90;

const LeaveQuerySchema = z.object({
  from: zDateKey.optional(),
  to: zDateKey.optional(),
  userId: z.string().min(1).max(100).optional(),
});

/**
 * GET /api/leave?from=&to=&userId=
 * The caller's marked leave overlapping [from, to] (default: the last 90
 * days and everything upcoming), newest first. Admins may pass userId.
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = Object.fromEntries(new URL(req.url).searchParams);
    const q = LeaveQuerySchema.safeParse(params);
    if (!q.success) {
      return NextResponse.json({ error: q.error.issues[0]?.message ?? "Invalid query" }, { status: 400 });
    }

    const userId = await resolveEffectiveUserId(session.user.id, q.data.userId);
    if (!userId) {
      return NextResponse.json({ error: "Forbidden: admin access required" }, { status: 403 });
    }

    let from = q.data.from;
    if (!from) {
      const today = dateKeyInTz(Date.now(), await getUserTimeZone(userId));
      from = addDaysToKey(today, -DEFAULT_LOOKBACK_DAYS);
    }
    const to = q.data.to;
    if (to && to < from) {
      return NextResponse.json({ error: "to must be on or after from" }, { status: 400 });
    }

    const rows = await prisma.leave.findMany({
      where: {
        userId,
        endDate: { gte: dateKeyToDbDate(from) },
        ...(to ? { startDate: { lte: dateKeyToDbDate(to) } } : {}),
      },
      orderBy: { startDate: "desc" },
      take: 500,
    });

    return NextResponse.json({ leaves: rows.map(serializeLeave) });
  } catch (error) {
    console.error("GET leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/** POST /api/leave { startDate, endDate?, reason } — mark your own leave. 201 · 409 overlap. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, LeaveInputSchema);
    if (!parsed.ok) return parsed.response;
    const { startDate, endDate, reason } = parsed.data;
    const start = dateKeyToDbDate(startDate);
    const end = dateKeyToDbDate(endDate);

    const conflict = await overlapResponse(userId, start, end);
    if (conflict) return conflict;

    const leave = await prisma.leave.create({
      data: { userId, startDate: start, endDate: end, reason },
    });

    await audit({
      actor: sessionActor(session),
      action: "leave.create",
      targetUserId: userId,
      entity: "Leave",
      entityId: leave.id,
      details: leaveAuditDetails(leave),
      req,
    });

    return NextResponse.json(serializeLeave(leave), { status: 201 });
  } catch (error) {
    console.error("POST leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
