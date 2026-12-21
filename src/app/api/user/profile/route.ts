import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isValidTimeZone } from "@/lib/time";
import { parseJson, z } from "@/lib/validation";
import { audit, diffFields, sessionActor } from "@/lib/audit";

const PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  notificationsEnabled: true,
  notifyOnCompletion: true,
  notifyConstant: true,
  notifyInterval: true,
  timeFormat: true,
  workHours: true,
  workMinutes: true,
  breakMinutes: true,
  timezone: true,
  useServerPolicy: true,
} as const;

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: PROFILE_SELECT,
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json(user);
  } catch (error) {
    console.error("GET Profile Error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

const ProfileSchema = z.object({
  name: z.string().trim().max(100, "Name is too long").nullable().optional(),
  notificationsEnabled: z.boolean().optional(),
  notifyOnCompletion: z.boolean().optional(),
  notifyConstant: z.boolean().optional(),
  notifyInterval: z.number().int().min(5).max(480).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  workHours: z.number().int().min(0).max(24).optional(),
  workMinutes: z.number().int().min(0).max(59).optional(),
  breakMinutes: z.number().int().min(0).max(1440).optional(),
  // "" means "not set" (the settings form may send it before detection runs)
  timezone: z
    .string()
    .trim()
    .transform((v) => (v === "" ? undefined : v))
    .refine((v) => v === undefined || isValidTimeZone(v), "Invalid timezone")
    .optional(),
  useServerPolicy: z.boolean().optional(),
}).refine(
  (d) => d.workHours === undefined || d.workHours < 24 || !d.workMinutes,
  { message: "Work duration cannot exceed 24 hours", path: ["workMinutes"] },
);

export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, ProfileSchema);
    if (!parsed.ok) return parsed.response;
    const data = parsed.data;

    const before = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: PROFILE_SELECT,
    });

    const updatedUser = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        name: data.name,
        notificationsEnabled: data.notificationsEnabled,
        notifyOnCompletion: data.notifyOnCompletion,
        notifyConstant: data.notifyConstant,
        notifyInterval: data.notifyInterval,
        timeFormat: data.timeFormat,
        workHours: data.workHours,
        workMinutes: data.workMinutes,
        breakMinutes: data.breakMinutes,
        timezone: data.timezone,
        useServerPolicy: data.useServerPolicy,
      },
      select: PROFILE_SELECT,
    });

    if (before) {
      // id/email never change here, so only edited fields end up in the diff.
      const changes = diffFields(before, updatedUser);
      if (Object.keys(changes).length > 0) {
        await audit({
          actor: sessionActor(session),
          action: "profile.update",
          entity: "User",
          entityId: session.user.id,
          details: changes,
          req,
        });
      }
    }

    return NextResponse.json(updatedUser);
  } catch (error) {
    console.error("PUT Profile Error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
