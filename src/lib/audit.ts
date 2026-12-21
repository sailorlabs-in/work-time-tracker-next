import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export interface AuditActor {
  id: string | null;
  email?: string | null;
}

export interface AuditEntry {
  actor: AuditActor | null; // null = system / cron
  action: string; // "worklog.update", "day.clear", "admin.grant", "leave.approve", ...
  /** Affected user. Omit to default to the actor; pass null for global changes. */
  targetUserId?: string | null;
  entity?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  req?: Request;
}

function clientIp(req?: Request): string | null {
  if (!req) return null;
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || null;
  return req.headers.get("x-real-ip");
}

/** Make values JSON-safe (Dates → ISO strings, BigInt → number). */
function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value ?? {}, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
  ) as Prisma.InputJsonValue;
}

/**
 * Record an audit entry. Never throws — auditing must not break the request
 * that triggered it.
 */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actor?.id ?? null,
        actorEmail: entry.actor?.email ?? null,
        targetUserId:
          entry.targetUserId !== undefined ? entry.targetUserId : (entry.actor?.id ?? null),
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        details: toJson(entry.details),
        ip: clientIp(entry.req),
      },
    });
  } catch (err) {
    console.error("[audit] failed to record", entry.action, err);
  }
}

/** Small helper for "before → after" diffs of plain records. */
export function diffFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    if (JSON.stringify(norm(a)) !== JSON.stringify(norm(b))) out[key] = { from: norm(a), to: norm(b) };
  }
  return out;
}

/** Audit actor for a signed-in session user. */
export function sessionActor(session: {
  user?: { id?: string | null; email?: string | null } | null;
} | null): AuditActor | null {
  const id = session?.user?.id;
  return id ? { id, email: session?.user?.email ?? null } : null;
}

/** Compact, JSON-friendly summary of a work session for audit details. */
export function sessionSummary(log: {
  id?: string;
  punchIn: Date;
  punchOut: Date | null;
}): { id?: string; punchIn: string; punchOut: string | null } {
  return {
    ...(log.id ? { id: log.id } : {}),
    punchIn: log.punchIn.toISOString(),
    punchOut: log.punchOut ? log.punchOut.toISOString() : null,
  };
}
