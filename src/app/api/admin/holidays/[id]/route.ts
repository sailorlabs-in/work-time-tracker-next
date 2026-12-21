import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HolidayInputSchema } from "@/lib/api-services";
import { dateKeyToDbDate } from "@/lib/time";
import { parseJson } from "@/lib/validation";
import { audit, diffFields, sessionActor } from "@/lib/audit";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;

    const existing = await prisma.holiday.findUnique({ where: { id } });
    const { count } = await prisma.holiday.deleteMany({
      where: { id },
    });
    if (count === 0 || !existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await audit({
      actor: sessionActor(session),
      action: "holiday.delete",
      targetUserId: null,
      entity: "Holiday",
      entityId: id,
      details: {
        name: existing.name,
        date: existing.date.toISOString().slice(0, 10),
        durationMinutes: existing.durationMinutes,
      },
      req,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete holiday error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    const parsed = await parseJson(req, HolidayInputSchema);
    if (!parsed.ok) return parsed.response;
    const { name, date, durationMinutes } = parsed.data;

    const existing = await prisma.holiday.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const updatedHoliday = await prisma.holiday.update({
      where: { id },
      data: {
        name,
        date: dateKeyToDbDate(date),
        durationMinutes: durationMinutes ?? null,
      },
    });

    await audit({
      actor: sessionActor(session),
      action: "holiday.update",
      targetUserId: null,
      entity: "Holiday",
      entityId: id,
      details: diffFields(
        { name: existing.name, date: existing.date, durationMinutes: existing.durationMinutes },
        { name: updatedHoliday.name, date: updatedHoliday.date, durationMinutes: updatedHoliday.durationMinutes },
      ),
      req,
    });

    return NextResponse.json(updatedHoliday);
  } catch (error) {
    console.error("Update holiday error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
