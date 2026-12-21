import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { vibeServerClient } from "@/lib/vibe-server-client";
import { isCronAuthorized } from "@/lib/cronAuth";
import { formatShortTime, minutesOfDayInTz, safeTimeZone, timeToMinutes } from "@/lib/time";
import type { CustomNotification } from "@/types/timer";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Local 07:00–20:00 window in which notifications may be sent. */
const WINDOW_START_MIN = 7 * 60;
const WINDOW_END_MIN = 20 * 60;

function timeStrToMs(val: string): number {
  return timeToMinutes(val) * 60 * 1000;
}

async function push(email: string, title: string, body: string): Promise<boolean> {
  if (!vibeServerClient) return false;
  await vibeServerClient.notification({
    notificationData: { title, body },
    externalUsers: [email],
  });
  return true;
}

interface FlagUpdate {
  otFired: boolean;
  interval: number | null;
  firedCustomIds: Set<string>;
}

/**
 * Persist fired-notification flags without clobbering a concurrent client
 * write: re-read, merge monotonically, and write only if nothing changed in
 * between (optimistic check on lastUpdated). lastUpdated is bumped by 1 so the
 * client's next handshake adopts the server state (and its flags) instead of
 * pushing back a copy that still says "not fired".
 */
async function persistFlags(timerId: string, update: FlagUpdate): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const fresh = await prisma.timerState.findUnique({
      where: { id: timerId },
      select: {
        lastUpdated: true,
        hasFiredOtNotification: true,
        lastNotifiedInterval: true,
        customNotifications: true,
      },
    });
    if (!fresh) return;

    const notifs = ((fresh.customNotifications as unknown as CustomNotification[]) || []).map((n) =>
      update.firedCustomIds.has(n.id) ? { ...n, hasFired: true } : n,
    );

    const { count } = await prisma.timerState.updateMany({
      where: { id: timerId, lastUpdated: fresh.lastUpdated },
      data: {
        hasFiredOtNotification: fresh.hasFiredOtNotification || update.otFired,
        lastNotifiedInterval: Math.max(fresh.lastNotifiedInterval, update.interval ?? 0),
        customNotifications: notifs as unknown as Prisma.InputJsonValue,
        lastUpdated: fresh.lastUpdated + BigInt(1),
      },
    });
    if (count > 0) return;
  }
  console.warn(`[cron/notify] Could not persist notification flags for timer ${timerId} (concurrent updates)`);
}

// ── Route ─────────────────────────────────────────────────────────────────────

/**
 * GET and POST /api/cron/notify
 * Called every minute by an external cron scheduler.
 * Sends progress + completion push notifications for all active timers.
 * Only fires between 07:00–20:00 in EACH USER'S timezone.
 *
 * Secured by: Authorization: Bearer <CRON_SECRET>
 * (?secret=<CRON_SECRET> still works but is deprecated — it leaks into logs.)
 */
export async function GET(req: Request) {
  return handleNotify(req);
}

export async function POST(req: Request) {
  return handleNotify(req);
}

async function handleNotify(req: Request) {
  // 1. Auth check
  if (!isCronAuthorized(req, { allowQuerySecret: true, route: "cron/notify" })) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const nowMs = Date.now();

  try {
    // 2. Fetch all active timers with user notification prefs
    const activeTimers = await prisma.timerState.findMany({
      where: { isActive: true },
      include: {
        user: {
          select: {
            email: true,
            timezone: true,
            notificationsEnabled: true,
            notifyOnCompletion: true,
            notifyConstant: true,
            notifyInterval: true,
          },
        },
      },
    });

    const results = {
      processed: 0,
      skippedOutsideWindow: 0,
      completionSent: 0,
      progressSent: 0,
      errors: 0,
    };

    for (const timer of activeTimers) {
      results.processed++;

      const { user } = timer;
      if (!user.notificationsEnabled || !user.email) continue;

      // 3. Per-user local-time window
      const tz = safeTimeZone(user.timezone);
      const localMin = minutesOfDayInTz(nowMs, tz);
      if (localMin < WINDOW_START_MIN || localMin >= WINDOW_END_MIN) {
        results.skippedOutsideWindow++;
        continue;
      }

      const lastStatusChangeMs = timer.lastStatusChange
        ? Number(timer.lastStatusChange)
        : 0;
      const currentSessionWork =
        timer.status === "working" && lastStatusChangeMs
          ? nowMs - lastStatusChangeMs
          : 0;
      const totalWorkNow = Number(timer.accumulatedWorkMs) + currentSessionWork;
      const targetWorkMs = Number(timer.targetWorkMs);

      const flags: FlagUpdate = { otFired: false, interval: null, firedCustomIds: new Set() };

      try {
        // ── Standard Completion Notification ───────────────────────────────────
        if (
          timer.status === "working" &&
          user.notifyOnCompletion &&
          !timer.hasFiredOtNotification &&
          targetWorkMs > 0 &&
          totalWorkNow >= targetWorkMs
        ) {
          if (
            await push(
              user.email,
              "Workday Complete! 🎉",
              "You have completed your target hours and are now entering Overtime.",
            )
          ) {
            results.completionSent++;
          }
          flags.otFired = true;
        }

        // ── Standard Progress / Interval Notification ─────────────────────────
        if (
          timer.status === "working" &&
          user.notifyConstant &&
          targetWorkMs > 0 &&
          totalWorkNow < targetWorkMs
        ) {
          const intervalMs = Math.max(1, user.notifyInterval ?? 30) * 60 * 1000;
          const currentMultiple = Math.floor(totalWorkNow / intervalMs);
          const lastNotified = timer.lastNotifiedInterval ?? 0;

          if (currentMultiple > lastNotified) {
            const remaining = targetWorkMs - totalWorkNow;
            if (
              await push(
                user.email,
                "Work Tracker Progress ⏱️",
                `You have completed ${formatShortTime(totalWorkNow)}, ${formatShortTime(remaining)} left.`,
              )
            ) {
              results.progressSent++;
            }
            flags.interval = currentMultiple;
          }
        }

        // ── Custom Notifications from JSON List ──────────────────────────────
        const customNotifs =
          (timer.customNotifications as unknown as CustomNotification[]) || [];

        for (const notif of customNotifs) {
          if (!notif || notif.hasFired || flags.firedCustomIds.has(notif.id)) continue;

          if (notif.type === "time") {
            // Wall-clock alert in the user's own timezone; trigger 1 minute early.
            const targetMin = timeToMinutes(notif.value);
            if (Number.isFinite(targetMin) && localMin >= (targetMin > 0 ? targetMin - 1 : 0)) {
              if (await push(user.email, "Clock Time Alert ⏰", notif.title || `It is now ${notif.value}.`)) {
                results.progressSent++;
              }
              flags.firedCustomIds.add(notif.id);
            }
          } else if (notif.type === "complete") {
            const targetMs = timeStrToMs(notif.value);
            // Trigger 1 minute (60,000 ms) early
            if (targetMs > 0 && totalWorkNow >= targetMs - 60000) {
              if (
                await push(user.email, "Goal Completed! 🎉", `You completed your ${formatShortTime(targetMs)} target.`)
              ) {
                results.completionSent++;
              }
              flags.firedCustomIds.add(notif.id);
            }
          } else if (notif.type === "overtime") {
            const otMs = totalWorkNow - targetWorkMs;
            const otThresholdMs = timeStrToMs(notif.value);
            // Trigger 1 minute (60,000 ms) early
            if (Number.isFinite(otThresholdMs) && otMs >= otThresholdMs - 60000) {
              if (
                await push(
                  user.email,
                  "Overtime Alert! ⏱️",
                  `Your Overtime has reached ${formatShortTime(otThresholdMs)}.`,
                )
              ) {
                results.progressSent++;
              }
              flags.firedCustomIds.add(notif.id);
            }
          } else if (notif.type === "punch_out") {
            if (timer.status === "break" && lastStatusChangeMs) {
              const breakDurationMs = nowMs - lastStatusChangeMs;
              const thresholdMs = timeStrToMs(notif.value);
              // Trigger 1 minute (60,000 ms) early
              if (Number.isFinite(thresholdMs) && breakDurationMs >= thresholdMs - 60000) {
                if (
                  await push(
                    user.email,
                    "Break Time Alert! ⏱️",
                    `You have been punched out/on break for ${formatShortTime(thresholdMs)}.`,
                  )
                ) {
                  results.progressSent++;
                }
                flags.firedCustomIds.add(notif.id);
              }
            }
          }
        }

        if (flags.otFired || flags.interval !== null || flags.firedCustomIds.size > 0) {
          await persistFlags(timer.id, flags);
        }
      } catch (err) {
        console.error(`[cron/notify] Error processing timer ${timer.id}:`, err);
        results.errors++;
        // Still record what was already sent so it doesn't fire again.
        if (flags.otFired || flags.interval !== null || flags.firedCustomIds.size > 0) {
          await persistFlags(timer.id, flags).catch(() => {});
        }
      }
    }

    return NextResponse.json({ success: true, ...results });
  } catch (error) {
    console.error("[cron/notify] Fatal error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
