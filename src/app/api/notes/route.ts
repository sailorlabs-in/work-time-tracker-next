import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { noteDateRange, resolveEffectiveUserId } from "@/lib/api-services";
import { DATE_KEY_RE, dateKeyToDbDate } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";
import { audit, sessionActor } from "@/lib/audit";

// Notes are keyed by calendar day. Accepts "YYYY-MM-DD" or an ISO string whose
// date part is the day (legacy clients).
const zNoteDate = z
  .string()
  .transform((v) => v.split("T")[0])
  .pipe(z.string().regex(DATE_KEY_RE, "Expected YYYY-MM-DD"));

function dateParamToDb(value: string | null): Date | null {
  if (!value) return null;
  const key = value.split("T")[0];
  return DATE_KEY_RE.test(key) ? dateKeyToDbDate(key) : null;
}

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    if (date) {
      const day = dateParamToDb(date);
      if (!day) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      const note = await prisma.dayNote.findUnique({
        where: {
          userId_date: {
            userId: session.user.id,
            date: day,
          },
        },
      });
      return NextResponse.json(note);
    }

    // With no range only recent notes are returned (see DEFAULT_HISTORY_DAYS).
    const { start, end } = noteDateRange(startDate ?? undefined, endDate ?? undefined);
    const notes = await prisma.dayNote.findMany({
      where: {
        userId: session.user.id,
        date: { gte: start, lte: end },
      },
      orderBy: { date: "desc" },
    });
    return NextResponse.json(notes);
  } catch (error) {
    console.error("Fetch notes error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

const NotePostSchema = z.object({
  date: zNoteDate,
  note: z.string().max(5000, "Note is too long").nullable().optional(),
  targetUserId: z.string().min(1).optional(),
});

/** POST /api/notes { date, note, targetUserId? } — empty note deletes it. */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, NotePostSchema);
    if (!parsed.ok) return parsed.response;
    const { date, note, targetUserId } = parsed.data;

    const userId = await resolveEffectiveUserId(session.user.id, targetUserId);
    if (!userId) {
      return NextResponse.json({ error: "Forbidden: admin access required" }, { status: 403 });
    }

    const parsedDate = dateKeyToDbDate(date);
    const text = note?.trim() ?? "";

    if (text === "") {
      // Delete the record if note is cleared
      const { count } = await prisma.dayNote.deleteMany({
        where: { userId, date: parsedDate },
      });
      if (count > 0) {
        // Note text is private: only the fact and the day are recorded.
        await audit({
          actor: sessionActor(session),
          action: "note.delete",
          targetUserId: userId,
          entity: "DayNote",
          details: { date },
          req,
        });
      }
      return NextResponse.json({ success: true, deleted: true });
    }

    const updatedNote = await prisma.dayNote.upsert({
      where: {
        userId_date: { userId, date: parsedDate },
      },
      update: { note: text },
      create: { userId, date: parsedDate, note: text },
    });

    if (userId !== session.user.id) {
      await audit({
        actor: sessionActor(session),
        action: "note.admin_update",
        targetUserId: userId,
        entity: "DayNote",
        entityId: updatedNote.id,
        details: { date, length: text.length },
        req,
      });
    }

    return NextResponse.json({ success: true, note: updatedNote });
  } catch (error) {
    console.error("Save note error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const day = dateParamToDb(searchParams.get("date"));
    if (!day) {
      return NextResponse.json({ error: "Missing or invalid date" }, { status: 400 });
    }

    const { count } = await prisma.dayNote.deleteMany({
      where: {
        userId: session.user.id,
        date: day,
      },
    });

    if (count > 0) {
      await audit({
        actor: sessionActor(session),
        action: "note.delete",
        targetUserId: session.user.id,
        entity: "DayNote",
        details: { date: day.toISOString().slice(0, 10) },
        req,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete note error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
