import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTimerState } from "@/lib/api-services";
import { parseJson, z } from "@/lib/validation";
import type { CustomNotification } from "@/types/timer";

const zMs = z.number().finite().nonnegative();

const TimerSyncSchema = z.object({
  isActive: z.boolean().optional(),
  startTime: zMs.nullable().optional(),
  targetWorkMs: zMs.max(24 * 3_600_000).optional(),
  targetBreakMs: zMs.max(24 * 3_600_000).optional(),
  accumulatedWorkMs: zMs.optional(),
  accumulatedBreakMs: zMs.optional(),
  lastStatusChange: zMs.nullable().optional(),
  status: z.enum(["idle", "working", "break", "completed"]).optional(),
  logs: z
    .array(z.object({ type: z.string().max(50), time: zMs }))
    .max(500)
    .optional(),
  hasFiredOtNotification: z.boolean().optional(),
  lastNotifiedInterval: z.number().int().min(0).max(10_000).optional(),
  lastUpdated: zMs.optional(),
  customNotifications: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        type: z.enum(["time", "complete", "overtime", "punch_out"]),
        value: z.string().max(20),
        title: z.string().max(200).optional(),
        hasFired: z.boolean(),
      }),
    )
    .max(50)
    .optional(),
  force: z.boolean().optional(),
});

const big = (n: number) => BigInt(Math.round(n));

// GET — Retrieve saved timer state
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const timerState = await getTimerState(session.user.id);

    return NextResponse.json(timerState);
  } catch (error) {
    console.error("Get timer state error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// POST — Save/sync timer state
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const parsed = await parseJson(req, TimerSyncSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const incomingLastUpdated = big(body.lastUpdated ?? 0);
    const startTime = body.startTime ? big(body.startTime) : null;

    const existing = await prisma.timerState.findUnique({
      where: { userId },
      select: {
        lastUpdated: true,
        startTime: true,
        hasFiredOtNotification: true,
        lastNotifiedInterval: true,
        customNotifications: true,
      },
    });

    // Handshake conflict check: if server has newer state and force is not set, reject overwrite
    if (!body.force && existing?.lastUpdated && existing.lastUpdated > incomingLastUpdated) {
      const currentServerState = await getTimerState(userId);
      return NextResponse.json({
        success: false,
        conflict: true,
        serverState: currentServerState,
        message: "Server has newer state",
      });
    }

    // Notification flags only ever move forward within the same timer run
    // (same startTime), so neither the client nor the cron can "un-fire" a
    // notification and make it fire twice. A new day / new start resets them.
    let hasFiredOtNotification = body.hasFiredOtNotification ?? false;
    let lastNotifiedInterval = body.lastNotifiedInterval ?? 0;
    let customNotifications: CustomNotification[] = body.customNotifications ?? [];

    let mergedFromServer = false;
    const sameRun = existing && startTime !== null && existing.startTime === startTime;
    if (sameRun) {
      const before = JSON.stringify([hasFiredOtNotification, lastNotifiedInterval, customNotifications]);
      hasFiredOtNotification ||= existing.hasFiredOtNotification;
      lastNotifiedInterval = Math.max(lastNotifiedInterval, existing.lastNotifiedInterval);
      const storedFired = new Set(
        ((existing.customNotifications as unknown as CustomNotification[]) || [])
          .filter((n) => n && n.hasFired)
          .map((n) => n.id),
      );
      customNotifications = customNotifications.map((n) =>
        !n.hasFired && storedFired.has(n.id) ? { ...n, hasFired: true } : n,
      );
      mergedFromServer =
        before !== JSON.stringify([hasFiredOtNotification, lastNotifiedInterval, customNotifications]);
    }

    const data = {
      isActive: body.isActive ?? false,
      startTime,
      targetWorkMs: big(body.targetWorkMs ?? 0),
      targetBreakMs: big(body.targetBreakMs ?? 0),
      accumulatedWorkMs: big(body.accumulatedWorkMs ?? 0),
      accumulatedBreakMs: big(body.accumulatedBreakMs ?? 0),
      lastStatusChange: body.lastStatusChange ? big(body.lastStatusChange) : null,
      status: body.status ?? "idle",
      logs: (body.logs ?? []) as Prisma.InputJsonValue,
      hasFiredOtNotification,
      lastNotifiedInterval,
      // +1 when we merged server-side flags in, so the client's next
      // handshake sees a newer server state and adopts the fired flags.
      lastUpdated: mergedFromServer ? incomingLastUpdated + BigInt(1) : incomingLastUpdated,
      customNotifications: customNotifications as unknown as Prisma.InputJsonValue,
    };

    const timerState = await prisma.timerState.upsert({
      where: { userId },
      update: data,
      create: { userId, ...data },
    });

    const resolvedState = await getTimerState(userId);

    return NextResponse.json({
      success: true,
      updatedAt: timerState.updatedAt,
      timerState: resolvedState,
    });
  } catch (error) {
    console.error("Sync timer state error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// DELETE — Clear timer state (on reset)
export async function DELETE() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await prisma.timerState.deleteMany({
      where: { userId: session.user.id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete timer state error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
