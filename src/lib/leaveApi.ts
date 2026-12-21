import "server-only";
import { NextResponse } from "next/server";
import type { Leave } from "@prisma/client";
import { prisma } from "@/lib/db";
import { MAX_LEAVE_DAYS, MAX_LEAVE_REASON, daysInclusive, dbDateToKey } from "@/lib/leave";
import { dateKeyToDbDate } from "@/lib/time";
import { z, zDateKey } from "@/lib/validation";

export interface SerializedLeave {
  id: string;
  userId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
  reason: string;
  days: number; // calendar days covered
  createdAt: string;
  updatedAt: string;
}

export function serializeLeave(l: Leave): SerializedLeave {
  const startDate = dbDateToKey(l.startDate);
  const endDate = dbDateToKey(l.endDate);
  return {
    id: l.id,
    userId: l.userId,
    startDate,
    endDate,
    reason: l.reason,
    days: daysInclusive(startDate, endDate),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export function leaveAuditDetails(l: Leave): Record<string, unknown> {
  return {
    startDate: dbDateToKey(l.startDate),
    endDate: dbDateToKey(l.endDate),
    reason: l.reason,
  };
}

/** Body of POST /api/leave and PATCH /api/leave/[id]. endDate defaults to startDate. */
export const LeaveInputSchema = z
  .object({
    startDate: zDateKey,
    endDate: zDateKey.optional().nullable(),
    reason: z
      .string()
      .trim()
      .min(1, "Add a short reason")
      .max(MAX_LEAVE_REASON, `Reason is too long (max ${MAX_LEAVE_REASON} characters)`),
  })
  .transform((d) => ({ ...d, endDate: d.endDate || d.startDate }))
  .refine((d) => d.endDate >= d.startDate, { message: "End date must be on or after the start date", path: ["endDate"] })
  .refine((d) => daysInclusive(d.startDate, d.endDate) <= MAX_LEAVE_DAYS, {
    message: `A single leave can cover at most ${MAX_LEAVE_DAYS} days`,
    path: ["endDate"],
  });

/**
 * 409 response when [start, end] overlaps another leave of the user (each
 * day shows one leave on the calendar), else null.
 */
export async function overlapResponse(
  userId: string,
  start: Date,
  end: Date,
  excludeId?: string,
): Promise<NextResponse | null> {
  const overlap = await prisma.leave.findFirst({
    where: {
      userId,
      startDate: { lte: end },
      endDate: { gte: start },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, startDate: true, endDate: true },
  });
  if (!overlap) return null;
  const s = dbDateToKey(overlap.startDate);
  const e = dbDateToKey(overlap.endDate);
  return NextResponse.json(
    {
      error: `This overlaps with leave you already marked (${s === e ? s : `${s} to ${e}`})`,
      code: "LEAVE_OVERLAP",
      conflictId: overlap.id,
    },
    { status: 409 },
  );
}

/** The user's leave overlapping the inclusive [fromKey, toKey] day range. */
export async function getLeavesInRange(userId: string, fromKey: string, toKey: string): Promise<SerializedLeave[]> {
  const rows = await prisma.leave.findMany({
    where: {
      userId,
      endDate: { gte: dateKeyToDbDate(fromKey) },
      startDate: { lte: dateKeyToDbDate(toKey) },
    },
    orderBy: { startDate: "desc" },
  });
  return rows.map(serializeLeave);
}
