import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUserTimeZone } from "@/lib/api-services";
import { dayRangeInTz } from "@/lib/time";
import { z, zDateKey } from "@/lib/validation";

const AuditQuerySchema = z.object({
  targetUserId: z.string().min(1).max(100).optional(),
  actorId: z.string().min(1).max(100).optional(),
  action: z.string().trim().min(1).max(100).optional(), // prefix match: "leave." / "worklog"
  from: zDateKey.optional(), // in the admin's timezone
  to: zDateKey.optional(),
  cursor: z.string().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * GET /api/admin/audit?targetUserId=&actorId=&action=&from=&to=&cursor=&limit=
 * Newest first. Pass the previous response's nextCursor to get the next page.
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

    const q = AuditQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) {
      return NextResponse.json({ error: q.error.issues[0]?.message ?? "Invalid query" }, { status: 400 });
    }
    const { targetUserId, actorId, action, from, to, cursor, limit } = q.data;

    const tz = from || to ? await getUserTimeZone(session.user.id) : null;
    const createdAt: Prisma.DateTimeFilter = {};
    if (from && tz) createdAt.gte = dayRangeInTz(from, tz).start;
    if (to && tz) createdAt.lte = dayRangeInTz(to, tz).end;

    const where: Prisma.AuditLogWhereInput = {
      ...(targetUserId ? { targetUserId } : {}),
      ...(actorId ? { actorId } : {}),
      ...(action ? { action: { startsWith: action } } : {}),
      ...(from || to ? { createdAt } : {}),
    };

    const rows = await prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    const ids = new Set<string>();
    for (const r of page) {
      if (r.actorId) ids.add(r.actorId);
      if (r.targetUserId) ids.add(r.targetUserId);
    }
    const users = ids.size
      ? await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true } })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));

    const items = page.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      details: r.details,
      ip: r.ip,
      actor: r.actorId
        ? (byId.get(r.actorId) ?? { id: r.actorId, name: null, email: r.actorEmail })
        : null, // null = system / cron
      target: r.targetUserId
        ? (byId.get(r.targetUserId) ?? { id: r.targetUserId, name: null, email: null })
        : null,
    }));

    return NextResponse.json({ items, nextCursor: hasMore ? page[page.length - 1].id : null });
  } catch (error) {
    console.error("GET audit log error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
