import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getEffectiveWeekendPolicy, getHolidays, resolveEffectiveUserId } from "@/lib/api-services";
import { computeInsights } from "@/lib/insights";
import { daysInclusive } from "@/lib/leave";
import { MS_PER_HOUR, MS_PER_MINUTE, addDaysToKey, dateKeyInTz, dayRangeInTz, safeTimeZone } from "@/lib/time";
import { z, zDateKey } from "@/lib/validation";

const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 84; // 12 weeks

const InsightsQuerySchema = z.object({
  from: zDateKey.optional(),
  to: zDateKey.optional(),
  userId: z.string().min(1).max(100).optional(),
});

/**
 * GET /api/insights?from=YYYY-MM-DD&to=YYYY-MM-DD&userId=
 * Per-day aggregates in the user's timezone. `to` is clamped to today;
 * defaults to the last 12 weeks. Admins may pass userId.
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const q = InsightsQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) {
      return NextResponse.json({ error: q.error.issues[0]?.message ?? "Invalid query" }, { status: 400 });
    }

    const userId = await resolveEffectiveUserId(session.user.id, q.data.userId);
    if (!userId) {
      return NextResponse.json({ error: "Forbidden: admin access required" }, { status: 403 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true, workHours: true, workMinutes: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const tz = safeTimeZone(user.timezone);
    const now = Date.now();
    const today = dateKeyInTz(now, tz);
    let to = q.data.to ?? today;
    if (to > today) to = today;
    const from = q.data.from ?? addDaysToKey(to, -(DEFAULT_RANGE_DAYS - 1));
    if (from > to) {
      return NextResponse.json({ error: "from must be on or before to (and not in the future)" }, { status: 400 });
    }
    if (daysInclusive(from, to) > MAX_RANGE_DAYS) {
      return NextResponse.json({ error: `Range can be at most ${MAX_RANGE_DAYS} days` }, { status: 400 });
    }

    const dailyWorkMs = user.workHours * MS_PER_HOUR + user.workMinutes * MS_PER_MINUTE;
    const [sessions, offEntries, policy] = await Promise.all([
      prisma.workLog.findMany({
        where: {
          userId,
          punchIn: { gte: dayRangeInTz(from, tz).start, lte: dayRangeInTz(to, tz).end },
        },
        orderBy: { punchIn: "asc" },
        select: { punchIn: true, punchOut: true, status: true },
      }),
      getHolidays(userId, `${from}T00:00:00.000Z`, `${to}T23:59:59.999Z`),
      getEffectiveWeekendPolicy(userId),
    ]);

    const { days, totals } = computeInsights({
      sessions,
      tz,
      fromKey: from,
      toKey: to,
      now,
      dailyWorkMs,
      policy,
      offEntries,
    });

    return NextResponse.json({ from, to, timezone: tz, dailyWorkMs, days, totals });
  } catch (error) {
    console.error("GET insights error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
