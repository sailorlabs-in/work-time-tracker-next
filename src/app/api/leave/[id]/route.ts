import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LeaveInputSchema, leaveAuditDetails, overlapResponse, serializeLeave } from "@/lib/leaveApi";
import { audit, diffFields, sessionActor } from "@/lib/audit";
import { dateKeyToDbDate } from "@/lib/time";
import { parseJson } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

/** The caller's own leave, or null (someone else's leave is reported as not found). */
async function findOwnLeave(id: string, userId: string) {
  const leave = await prisma.leave.findUnique({ where: { id } });
  return leave && leave.userId === userId ? leave : null;
}

/** PATCH /api/leave/[id] { startDate, endDate?, reason } — edit your own leave. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, LeaveInputSchema);
    if (!parsed.ok) return parsed.response;

    const { id } = await params;
    const before = await findOwnLeave(id, userId);
    if (!before) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const { startDate, endDate, reason } = parsed.data;
    const start = dateKeyToDbDate(startDate);
    const end = dateKeyToDbDate(endDate);

    const conflict = await overlapResponse(userId, start, end, id);
    if (conflict) return conflict;

    const updated = await prisma.leave.update({
      where: { id },
      data: { startDate: start, endDate: end, reason },
    });

    await audit({
      actor: sessionActor(session),
      action: "leave.update",
      targetUserId: userId,
      entity: "Leave",
      entityId: id,
      details: diffFields(leaveAuditDetails(before), leaveAuditDetails(updated)),
      req,
    });

    return NextResponse.json(serializeLeave(updated));
  } catch (error) {
    console.error("PATCH leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/** DELETE /api/leave/[id] — remove your own leave. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const { id } = await params;
    const leave = await findOwnLeave(id, userId);
    if (!leave) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.leave.delete({ where: { id } });

    await audit({
      actor: sessionActor(session),
      action: "leave.delete",
      targetUserId: userId,
      entity: "Leave",
      entityId: id,
      details: leaveAuditDetails(leave),
      req,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
