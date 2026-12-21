import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HolidayInputSchema } from "@/lib/api-services";
import { dateKeyToDbDate } from "@/lib/time";
import { parseJson } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const holidays = await prisma.holiday.findMany({
      orderBy: { date: "desc" },
    });

    return NextResponse.json(holidays);
  } catch (error) {
    console.error("Fetch admin holidays error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const parsed = await parseJson(req, HolidayInputSchema);
    if (!parsed.ok) return parsed.response;
    const { name, date, durationMinutes } = parsed.data;

    const holiday = await prisma.holiday.create({
      data: {
        name,
        date: dateKeyToDbDate(date),
        durationMinutes: durationMinutes ?? null,
        adminId: session.user.id,
      },
    });

    await audit({
      actor: sessionActor(session),
      action: "holiday.create",
      targetUserId: null,
      entity: "Holiday",
      entityId: holiday.id,
      details: { name, date, durationMinutes: holiday.durationMinutes },
      req,
    });

    return NextResponse.json(holiday, { status: 201 });
  } catch (error) {
    console.error("Create holiday error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
