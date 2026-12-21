import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getEffectiveWeekendPolicy, getUserTimeZone } from "@/lib/api-services";
import { dbDateToKey } from "@/lib/leave";
import { leaveAuditDetails, serializeLeave } from "@/lib/leaveApi";
import { notifyAdminsAboutLeave } from "@/lib/leaveNotify";
import { audit, sessionActor } from "@/lib/audit";
import { dateKeyInTz } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";

const LeavePatchSchema = z.object({ action: z.literal("cancel", { error: "Unsupported action" }) });

/**
 * PATCH /api/leave/[id] { action: "cancel" }
 * The owner can cancel a pending request, or an approved one that hasn't
 * started yet (in their timezone).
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
    const userId = session.user.id;

    const parsed = await parseJson(req, LeavePatchSchema);
    if (!parsed.ok) return parsed.response;

    const { id } = await params;
    const leave = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!leave || leave.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const tz = await getUserTimeZone(userId);
    const today = dateKeyInTz(Date.now(), tz);
    const startsInFuture = dbDateToKey(leave.startDate) > today;
    const cancellable = leave.status === "pending" || (leave.status === "approved" && startsInFuture);
    if (!cancellable) {
      return NextResponse.json(
        {
          error:
            leave.status === "approved"
              ? "Approved leave that has already started can't be cancelled. Ask an admin."
              : `A ${leave.status} request can't be cancelled`,
        },
        { status: 409 },
      );
    }

    // Guard against a concurrent review: only flip from the status we saw.
    const { count } = await prisma.leaveRequest.updateMany({
      where: { id, status: leave.status },
      data: { status: "cancelled" },
    });
    if (count === 0) {
      return NextResponse.json({ error: "This request was just changed. Reload and try again." }, { status: 409 });
    }
    const updated = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });

    await audit({
      actor: sessionActor(session),
      action: "leave.cancel",
      targetUserId: userId,
      entity: "LeaveRequest",
      entityId: id,
      details: { ...leaveAuditDetails(updated), previousStatus: leave.status },
      req,
    });

    if (leave.status === "approved") {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } });
      if (user) await notifyAdminsAboutLeave(updated, user, "cancelled", req);
    }

    return NextResponse.json(serializeLeave(updated, await getEffectiveWeekendPolicy(userId)));
  } catch (error) {
    console.error("PATCH leave error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
