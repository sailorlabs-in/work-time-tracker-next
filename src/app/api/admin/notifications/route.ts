import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HOUR_S, sendPush } from "@/lib/vibe-server-client";
import { parseJson, z } from "@/lib/validation";

const AdminNotificationSchema = z.object({
  /** A user id, or "all" for every user. */
  userId: z.string().min(1, "Missing required fields"),
  message: z.string().trim().min(1, "Missing required fields").max(1000, "Message is too long"),
});

export async function POST(request: Request) {
  const session = await auth();

  if (!session || !session.user || !session.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const parsed = await parseJson(request, AdminNotificationSchema);
    if (!parsed.ok) return parsed.response;
    const { userId, message } = parsed.data;

    // Browsers register with the user's email; skip users who turned notifications off.
    const recipients = await prisma.user.findMany({
      where: { notificationsEnabled: true, ...(userId === "all" ? {} : { id: userId }) },
      select: { email: true },
    });

    try {
      const sent = await sendPush(
        recipients.map((u) => u.email),
        {
          title: "New Announcement",
          body: message,
          url: "/dashboard",
          // Unique, so a second announcement does not replace an unread one.
          tag: `announcement-${Date.now()}`,
          ttl: 72 * HOUR_S,
        },
      );
      if (!sent && recipients.length > 0) {
        return NextResponse.json({ error: "Push notifications are not configured on this server." }, { status: 503 });
      }
    } catch (pushErr) {
      console.error("Failed to dispatch push notification:", pushErr);
      return NextResponse.json(
        { error: "The push service could not be reached. Try again in a moment." },
        { status: 502 },
      );
    }

    return NextResponse.json({ success: true, recipients: recipients.length }, { status: 201 });
  } catch (error) {
    console.error("Failed to process notification:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

