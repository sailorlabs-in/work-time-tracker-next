import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getEffectiveWeekendPolicy } from "@/lib/api-services";
import { leaveAuditDetails, serializeLeave } from "@/lib/leaveApi";
import { notifyUserAboutLeaveDecision } from "@/lib/leaveNotify";
import { audit, sessionActor } from "@/lib/audit";
import { parseJson, z } from "@/lib/validation";

const ReviewSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  reviewNote: z.string().trim().max(500, "Note is too long (max 500 characters)").optional().nullable(),
});

/**
 * PATCH /api/admin/leave/[id] { status: "approved" | "rejected", reviewNote? }
 * pending → approved | rejected; approved → rejected (revoke).
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!session.user.isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseJson(req, ReviewSchema);
    if (!parsed.ok) return parsed.response;
    const { status } = parsed.data;
    const reviewNote = parsed.data.reviewNote?.trim() || null;

    const { id } = await params;
    const leave = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!leave) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const allowed =
      leave.status === "pending" || (leave.status === "approved" && status === "rejected");
    if (!allowed) {
      return NextResponse.json(
        { error: `Can't change a ${leave.status} request to ${status}` },
        { status: 409 },
      );
    }

    if (status === "approved") {
      const overlap = await prisma.leaveRequest.findFirst({
        where: {
          id: { not: id },
          userId: leave.userId,
          status: "approved",
          startDate: { lte: leave.endDate },
          endDate: { gte: leave.startDate },
        },
        select: { id: true },
      });
      if (overlap) {
        return NextResponse.json(
          { error: "This overlaps with another approved leave of this user", code: "LEAVE_OVERLAP", conflictId: overlap.id },
          { status: 409 },
        );
      }
    }

    const { count } = await prisma.leaveRequest.updateMany({
      where: { id, status: leave.status },
      data: { status, reviewNote, reviewedById: session.user.id, reviewedAt: new Date() },
    });
    if (count === 0) {
      return NextResponse.json({ error: "This request was just changed. Reload and try again." }, { status: 409 });
    }
    const updated = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });

    await audit({
      actor: sessionActor(session),
      action: status === "approved" ? "leave.approve" : "leave.reject",
      targetUserId: leave.userId,
      entity: "LeaveRequest",
      entityId: id,
      details: { ...leaveAuditDetails(updated), previousStatus: leave.status, reviewNote },
      req,
    });

    await notifyUserAboutLeaveDecision(updated, leave.userId, req);

    return NextResponse.json(serializeLeave(updated, await getEffectiveWeekendPolicy(leave.userId)));
  } catch (error) {
    console.error("PATCH admin leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
