import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getEffectiveWeekendPolicy,
  getUserTimeZone,
  resolveEffectiveUserId,
} from "@/lib/api-services";
import { LEAVE_DAY_PARTS, LEAVE_TYPES, MAX_LEAVE_DAYS, countLeaveDays, daysInclusive } from "@/lib/leave";
import { leaveAuditDetails, serializeLeave } from "@/lib/leaveApi";
import { notifyAdminsAboutLeave } from "@/lib/leaveNotify";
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
 * The caller's leave requests overlapping [from, to] (default: the last 90
 * days and everything upcoming). Admins may pass userId.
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

    const tz = await getUserTimeZone(userId);
    const today = dateKeyInTz(Date.now(), tz);
    const from = q.data.from ?? addDaysToKey(today, -DEFAULT_LOOKBACK_DAYS);
    const to = q.data.to;
    if (to && to < from) {
      return NextResponse.json({ error: "to must be on or after from" }, { status: 400 });
    }

    const [rows, policy, yearRows] = await Promise.all([
      prisma.leaveRequest.findMany({
        where: {
          userId,
          endDate: { gte: dateKeyToDbDate(from) },
          ...(to ? { startDate: { lte: dateKeyToDbDate(to) } } : {}),
        },
        orderBy: { startDate: "desc" },
        take: 500,
      }),
      getEffectiveWeekendPolicy(userId),
      prisma.leaveRequest.findMany({
        where: {
          userId,
          status: { in: ["approved", "pending"] },
          startDate: { lte: dateKeyToDbDate(`${today.slice(0, 4)}-12-31`) },
          endDate: { gte: dateKeyToDbDate(`${today.slice(0, 4)}-01-01`) },
        },
      }),
    ]);

    // This calendar year's totals (requests crossing the year boundary count fully).
    const approvedDaysByType: Record<string, number> = {};
    let pendingCount = 0;
    for (const l of yearRows) {
      if (l.status === "pending") pendingCount++;
      else approvedDaysByType[l.leaveType] = (approvedDaysByType[l.leaveType] ?? 0) + countLeaveDays(l, policy);
    }

    return NextResponse.json({
      leaves: rows.map((l) => serializeLeave(l, policy)),
      summary: { year: Number(today.slice(0, 4)), approvedDaysByType, pendingCount },
    });
  } catch (error) {
    console.error("GET leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const LeaveCreateSchema = z
  .object({
    startDate: zDateKey,
    endDate: zDateKey,
    dayPart: z.enum(LEAVE_DAY_PARTS).default("full"),
    leaveType: z.enum(LEAVE_TYPES),
    reason: z.string().trim().max(500, "Reason is too long (max 500 characters)").optional().nullable(),
  })
  .refine((d) => d.endDate >= d.startDate, { message: "End date must be on or after the start date", path: ["endDate"] })
  .refine((d) => daysInclusive(d.startDate, d.endDate) <= MAX_LEAVE_DAYS, {
    message: `A single request can cover at most ${MAX_LEAVE_DAYS} days`,
    path: ["endDate"],
  })
  .refine((d) => d.dayPart === "full" || d.startDate === d.endDate, {
    message: "Half-day leave must start and end on the same day",
    path: ["dayPart"],
  });

/** POST /api/leave — request leave for yourself. 201 SerializedLeave · 409 overlap. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, LeaveCreateSchema);
    if (!parsed.ok) return parsed.response;
    const { startDate, endDate, dayPart, leaveType } = parsed.data;
    const reason = parsed.data.reason?.trim() || null;

    const start = dateKeyToDbDate(startDate);
    const end = dateKeyToDbDate(endDate);

    const overlap = await prisma.leaveRequest.findFirst({
      where: {
        userId,
        status: { in: ["pending", "approved"] },
        startDate: { lte: end },
        endDate: { gte: start },
      },
      select: { id: true, status: true },
    });
    if (overlap) {
      return NextResponse.json(
        {
          error: `This overlaps with an existing ${overlap.status} leave request`,
          code: "LEAVE_OVERLAP",
          conflictId: overlap.id,
        },
        { status: 409 },
      );
    }

    const [leave, user, policy] = await Promise.all([
      prisma.leaveRequest.create({
        data: { userId, startDate: start, endDate: end, dayPart, leaveType, reason },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } }),
      getEffectiveWeekendPolicy(userId),
    ]);

    await audit({
      actor: sessionActor(session),
      action: "leave.request",
      targetUserId: userId,
      entity: "LeaveRequest",
      entityId: leave.id,
      details: leaveAuditDetails(leave),
      req,
    });

    if (user) await notifyAdminsAboutLeave(leave, user, "requested", req);

    return NextResponse.json(serializeLeave(leave, policy), { status: 201 });
  } catch (error) {
    console.error("POST leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
