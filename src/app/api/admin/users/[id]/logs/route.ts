import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getWorkLogs, noteDateRange } from "@/lib/api-services";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();

  if (!session || !session.user || !session.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const { id } = await params;

  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;

    for (const v of [startDate, endDate]) {
      if (v && isNaN(new Date(v).getTime())) {
        return NextResponse.json({ error: "Invalid startDate/endDate" }, { status: 400 });
      }
    }

    // Without a range only recent history is returned (DEFAULT_HISTORY_DAYS).
    const { start, end } = noteDateRange(startDate, endDate);
    const notesPromise = prisma.dayNote.findMany({
      where: { userId: id, date: { gte: start, lte: end } },
      orderBy: { date: "desc" },
    });

    const [events, notes] = await Promise.all([
      getWorkLogs(id, startDate, endDate),
      notesPromise,
    ]);

    return NextResponse.json({ events, notes });
  } catch (error) {
    console.error("Failed to fetch user logs:", error);
    return NextResponse.json(
      { error: "Failed to fetch user logs" },
      { status: 500 },
    );
  }
}
