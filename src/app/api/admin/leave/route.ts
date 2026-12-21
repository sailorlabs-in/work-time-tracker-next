import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getEffectiveWeekendPolicy } from "@/lib/api-services";
import { LEAVE_STATUSES } from "@/lib/leave";
import { serializeLeave } from "@/lib/leaveApi";
import type { WeekendPolicyData } from "@/lib/weekendPolicy";
import { dateKeyToDbDate } from "@/lib/time";
import { z, zDateKey } from "@/lib/validation";

const AdminLeaveQuerySchema = z.object({
  status: z.enum(LEAVE_STATUSES).optional(),
  userId: z.string().min(1).max(100).optional(),
  from: zDateKey.optional(),
  to: zDateKey.optional(),
});

/**
 * GET /api/admin/leave?status=&userId=&from=&to=
 * All leave requests (newest start first, max 500) with requester and
 * reviewer names. from/to select requests overlapping that window.
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!session.user.isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const q = AdminLeaveQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) {
      return NextResponse.json({ error: q.error.issues[0]?.message ?? "Invalid query" }, { status: 400 });
    }
    const { status, userId, from, to } = q.data;
    if (from && to && to < from) {
      return NextResponse.json({ error: "to must be on or after from" }, { status: 400 });
    }

    const rows = await prisma.leaveRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(userId ? { userId } : {}),
        ...(from ? { endDate: { gte: dateKeyToDbDate(from) } } : {}),
        ...(to ? { startDate: { lte: dateKeyToDbDate(to) } } : {}),
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    const reviewerIds = [...new Set(rows.map((r) => r.reviewedById).filter((v): v is string => Boolean(v)))];
    const reviewers = reviewerIds.length
      ? await prisma.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, name: true, email: true } })
      : [];
    const reviewerById = new Map(reviewers.map((r) => [r.id, r]));

    // Weekend policy per requester (for the working-day count).
    const policyByUser = new Map<string, WeekendPolicyData>();
    for (const uid of new Set(rows.map((r) => r.userId))) {
      policyByUser.set(uid, await getEffectiveWeekendPolicy(uid));
    }

    const leaves = rows.map(({ user, ...l }) => ({
      ...serializeLeave(l, policyByUser.get(l.userId)!),
      user,
      reviewer: l.reviewedById ? (reviewerById.get(l.reviewedById) ?? null) : null,
    }));

    return NextResponse.json({ leaves });
  } catch (error) {
    console.error("GET admin leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
