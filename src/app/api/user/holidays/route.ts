import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HolidayInputSchema } from "@/lib/api-services";
import { dateKeyToDbDate } from "@/lib/time";
import { parseJson } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

// GET — Retrieve user's custom holidays
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    const where: Record<string, unknown> = { userId: session.user.id };

    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
        where.date = { gte: start, lte: end };
      }
    }

    const holidays = await prisma.userHoliday.findMany({
      where,
      orderBy: { date: "desc" },
    });

    return NextResponse.json(holidays);
  } catch (error) {
    console.error("GET user holidays error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// POST — Add a custom holiday
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, HolidayInputSchema);
    if (!parsed.ok) return parsed.response;
    const { name, date, durationMinutes } = parsed.data;

    const holiday = await prisma.userHoliday.create({
      data: {
        userId: session.user.id,
        name,
        date: dateKeyToDbDate(date),
        durationMinutes: durationMinutes ?? null,
      },
    });

    await audit({
      actor: sessionActor(session),
      action: "user_holiday.create",
      entity: "UserHoliday",
      entityId: holiday.id,
      details: { name, date, durationMinutes: holiday.durationMinutes },
      req,
    });

    return NextResponse.json(holiday);
  } catch (error) {
    console.error("POST user holiday error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
