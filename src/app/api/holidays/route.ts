import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getHolidays } from "@/lib/api-services";

/**
 * GET /api/holidays?startDate=&endDate=&userId=
 * The user's effective holidays (admin list, or their own list when they
 * opted out of the server policy) plus approved leave days (isLeave: true).
 */
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const requestedUserId = searchParams.get("userId");
    // Only admins may look at another user's holiday list.
    const targetUserId =
      requestedUserId && session.user.isAdmin ? requestedUserId : session.user.id;

    return NextResponse.json(await getHolidays(targetUserId, startDate, endDate));
  } catch (error) {
    console.error("Fetch holidays error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
