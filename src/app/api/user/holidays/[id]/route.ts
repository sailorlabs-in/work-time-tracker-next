import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HolidayInputSchema } from "@/lib/api-services";
import { dateKeyToDbDate } from "@/lib/time";
import { parseJson } from "@/lib/validation";
import { audit, diffFields, sessionActor } from "@/lib/audit";

const HolidayPatchSchema = HolidayInputSchema.partial();

// PUT — Update a user's custom holiday
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const parsed = await parseJson(req, HolidayPatchSchema);
    if (!parsed.ok) return parsed.response;
    const { name, date, durationMinutes } = parsed.data;

    // Verify ownership
    const existing = await prisma.userHoliday.findUnique({ where: { id } });
    if (!existing || existing.userId !== session.user.id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const updated = await prisma.userHoliday.update({
      where: { id },
      data: {
        name: name || existing.name,
        date: date ? dateKeyToDbDate(date) : existing.date,
        durationMinutes: durationMinutes !== undefined ? durationMinutes : existing.durationMinutes,
      },
    });

    await audit({
      actor: sessionActor(session),
      action: "user_holiday.update",
      entity: "UserHoliday",
      entityId: id,
      details: diffFields(
        { name: existing.name, date: existing.date, durationMinutes: existing.durationMinutes },
        { name: updated.name, date: updated.date, durationMinutes: updated.durationMinutes },
      ),
      req,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PUT user holiday error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// DELETE — Delete a user's custom holiday
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    // Verify ownership
    const existing = await prisma.userHoliday.findUnique({ where: { id } });
    if (!existing || existing.userId !== session.user.id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.userHoliday.delete({ where: { id } });

    await audit({
      actor: sessionActor(session),
      action: "user_holiday.delete",
      entity: "UserHoliday",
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
    console.error("DELETE user holiday error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
