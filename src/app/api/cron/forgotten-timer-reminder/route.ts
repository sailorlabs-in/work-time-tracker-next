import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { HOUR_S, sendPush } from "@/lib/vibe-server-client";
import { isCronAuthorized } from "@/lib/cronAuth";
import { minutesOfDayInTz, safeTimeZone } from "@/lib/time";

/** Local-time window (user's timezone) in which the reminder is sent. */
const WINDOW_START_MIN = 8 * 60;
const WINDOW_END_MIN = 11 * 60;
/** Flags older than this are cleared without a (stale) reminder. */
const MAX_FLAG_AGE_MS = 36 * 60 * 60 * 1000;

// ── Route ─────────────────────────────────────────────────────────────────────

/**
 * POST /api/cron/forgotten-timer-reminder
 * Call HOURLY (or at least once between 08:00 and 11:00 in every user's
 * timezone; the legacy 09:00 IST schedule still works for IST users).
 * Sends a push notification to users whose timer was auto-stopped (or stopped
 * by an admin), when it's 08:00–11:00 in the user's own timezone, then clears
 * their autoStoppedAt flag so it is sent once.
 *
 * Secured by: Authorization: Bearer <CRON_SECRET>
 */
export async function POST(req: Request) {
  // 1. Auth check
  if (!isCronAuthorized(req, { route: "cron/forgotten-timer-reminder" })) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const nowMs = Date.now();

  try {
    const flaggedUsers = await prisma.user.findMany({
      where: { autoStoppedAt: { not: null } },
      select: {
        id: true,
        email: true,
        timezone: true,
        notificationsEnabled: true,
        autoStoppedAt: true,
      },
    });

    const results = { notified: 0, cleared: 0, waiting: 0, errors: 0 };

    for (const user of flaggedUsers) {
      try {
        const tz = safeTimeZone(user.timezone);
        const localMin = minutesOfDayInTz(nowMs, tz);
        if (localMin < WINDOW_START_MIN || localMin >= WINDOW_END_MIN) {
          results.waiting++;
          continue;
        }

        if (!user.autoStoppedAt) continue;
        const stoppedAt = user.autoStoppedAt.getTime();
        // Stopped during this morning's window (e.g. by an admin)? Remind tomorrow.
        const windowOpenedAt = nowMs - (localMin - WINDOW_START_MIN) * 60_000;
        if (stoppedAt >= windowOpenedAt - 60_000) {
          results.waiting++;
          continue;
        }

        const isFresh = nowMs - stoppedAt <= MAX_FLAG_AGE_MS;

        // 2. Send push notification
        if (isFresh && user.notificationsEnabled && user.email) {
          const sent = await sendPush([user.email], {
            title: "Forgot to stop your timer? ⏰",
            body: "You forgot to stop last timer. Please update the time.",
            url: "/calendar",
            tag: "forgotten-timer",
            ttl: 12 * HOUR_S,
            actions: [
              { action: "fix-time", title: "Fix time", url: "/calendar" },
              { action: "dashboard", title: "Open dashboard", url: "/dashboard" },
            ],
            // If clearing the flag below fails, the next run must not remind again.
            idempotencyKey: `forgotten-timer:${user.id}:${stoppedAt}`,
          });
          if (sent) results.notified++;
        }

        // 3. Clear the autoStoppedAt flag (only if it wasn't re-set meanwhile)
        await prisma.user.updateMany({
          where: { id: user.id, autoStoppedAt: user.autoStoppedAt },
          data: { autoStoppedAt: null },
        });
        results.cleared++;
      } catch (err) {
        console.error(
          `[cron/forgotten-timer-reminder] Error for user ${user.id}:`,
          err,
        );
        results.errors++;
      }
    }

    return NextResponse.json({ success: true, ...results });
  } catch (error) {
    console.error("[cron/forgotten-timer-reminder] Fatal error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
