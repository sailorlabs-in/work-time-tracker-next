import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { getAppUrl, isEmailConfigured, noticeEmail, sendMail } from "@/lib/email";
import { vibeServerClient } from "@/lib/vibe-server-client";
import { dbDateToKey } from "@/lib/leave";

interface LeaveForNotice {
  id: string;
  startDate: Date;
  endDate: Date;
  dayPart: string;
  leaveType: string;
  reason: string | null;
  status: string;
  reviewNote: string | null;
}

interface Person {
  id: string;
  name: string | null;
  email: string;
}

const DAY_PART_LABEL: Record<string, string> = {
  full: "full day",
  first_half: "first half",
  second_half: "second half",
};

export function describeLeave(leave: Pick<LeaveForNotice, "startDate" | "endDate" | "dayPart" | "leaveType">): string {
  const s = dbDateToKey(leave.startDate);
  const e = dbDateToKey(leave.endDate);
  const when = s === e ? s : `${s} to ${e}`;
  return `${leave.leaveType} leave, ${when} (${DAY_PART_LABEL[leave.dayPart] ?? leave.dayPart})`;
}

/**
 * In-app Notification rows (awaited) + push and email (after the response,
 * best effort). Notification.type "ONE_TIME" = shown once.
 */
async function deliver(
  recipients: (Person & { notificationsEnabled: boolean })[],
  title: string,
  message: string,
  emailParagraphs: string[],
  ctaPath: string,
  req: Request,
): Promise<void> {
  if (recipients.length === 0) return;
  try {
    await prisma.notification.createMany({
      data: recipients.map((r) => ({ userId: r.id, message, type: "ONE_TIME" })),
    });
  } catch (err) {
    console.error("[leave-notify] failed to create notifications:", err);
  }

  const appUrl = getAppUrl(req);
  after(async () => {
    const pushTo = recipients.filter((r) => r.notificationsEnabled).map((r) => r.email);
    if (vibeServerClient && pushTo.length > 0) {
      try {
        await vibeServerClient.notification({
          notificationData: { title, body: message },
          externalUsers: pushTo,
        });
      } catch (err) {
        console.error("[leave-notify] push failed:", err instanceof Error ? err.message : err);
      }
    }
    if (isEmailConfigured()) {
      const mail = noticeEmail(title, emailParagraphs, { href: `${appUrl}${ctaPath}`, label: "Open" });
      for (const r of recipients) {
        try {
          await sendMail({ to: r.email, ...mail });
        } catch (err) {
          console.error("[leave-notify] email failed:", err instanceof Error ? err.message : err);
        }
      }
    }
  });
}

/** Tell every admin (except the requester) about a new / cancelled request. */
export async function notifyAdminsAboutLeave(
  leave: LeaveForNotice,
  requester: Person,
  event: "requested" | "cancelled",
  req: Request,
): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, id: { not: requester.id } },
    select: { id: true, name: true, email: true, notificationsEnabled: true },
  });
  const who = requester.name || requester.email;
  const what = describeLeave(leave);
  const title = event === "requested" ? "New leave request" : "Leave cancelled";
  const message =
    event === "requested" ? `${who} requested ${what}.` : `${who} cancelled ${what}.`;
  const paragraphs = [message];
  if (event === "requested" && leave.reason) paragraphs.push(`Reason: ${leave.reason}`);
  await deliver(admins, title, message, paragraphs, "/admin?tab=leave", req);
}

/** Tell the requester their leave was approved / rejected. */
export async function notifyUserAboutLeaveDecision(
  leave: LeaveForNotice,
  userId: string,
  req: Request,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, notificationsEnabled: true },
  });
  if (!user) return;
  const verdict = leave.status === "approved" ? "approved" : "rejected";
  const title = `Leave ${verdict}`;
  const message = `Your ${describeLeave(leave)} was ${verdict}.${leave.reviewNote ? ` Note: ${leave.reviewNote}` : ""}`;
  await deliver([user], title, message, [message], "/leave", req);
}
