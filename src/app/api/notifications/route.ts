import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseJson, z } from "@/lib/validation";

/**
 * GET /api/notifications?unread=1
 * The caller's in-app notifications (leave requests / decisions …), newest
 * first, max 50.
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const unreadOnly = new URL(req.url).searchParams.get("unread") === "1";

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: session.user.id, ...(unreadOnly ? { isRead: false } : {}) },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, message: true, type: true, isRead: true, createdAt: true },
      }),
      prisma.notification.count({ where: { userId: session.user.id, isRead: false } }),
    ]);

    return NextResponse.json({ notifications, unreadCount });
  } catch (error) {
    console.error("GET notifications error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const MarkReadSchema = z.union([
  z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

/** PATCH /api/notifications { ids: string[] } | { all: true } — mark as read. */
export async function PATCH(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const parsed = await parseJson(req, MarkReadSchema);
    if (!parsed.ok) return parsed.response;

    const { count } = await prisma.notification.updateMany({
      where: {
        userId: session.user.id,
        isRead: false,
        ...("ids" in parsed.data ? { id: { in: parsed.data.ids } } : {}),
      },
      data: { isRead: true },
    });
    return NextResponse.json({ updated: count });
  } catch (error) {
    console.error("PATCH notifications error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
