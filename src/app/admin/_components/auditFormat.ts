// Pure helpers for the audit-log tab (unit-tested).

export interface AuditPerson {
  id: string;
  name: string | null;
  email: string | null;
}

export interface AuditItem {
  id: string;
  createdAt: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  actor: AuditPerson | null;
  target: AuditPerson | null;
}

export interface AuditPage {
  items: AuditItem[];
  nextCursor: string | null;
}

/** Action-prefix filter options, grouped by area (value = prefix sent to the API). */
export const AUDIT_ACTION_GROUPS: { label: string; options: { value: string; label: string }[] }[] = [
  {
    label: "Work logs",
    options: [
      { value: "worklog.", label: "All work-log changes" },
      { value: "worklog.bulk_create", label: "Sessions added" },
      { value: "worklog.bulk_replace", label: "Day sessions replaced" },
      { value: "worklog.update", label: "Session edited" },
      { value: "worklog.delete", label: "Session deleted" },
      { value: "day.clear", label: "Day cleared" },
      { value: "session.", label: "Sessions merged / terminated" },
      { value: "break.add", label: "Break added" },
    ],
  },
  {
    label: "Timers",
    options: [
      { value: "timer.", label: "All timer actions" },
      { value: "timer.admin_stop", label: "Stopped by admin" },
      { value: "timer.auto_stop", label: "Auto-stopped" },
      { value: "timer.cleanup_zombies", label: "Zombie cleanup" },
    ],
  },
  {
    label: "Leave",
    options: [
      { value: "leave.", label: "All leave actions" },
      { value: "leave.create", label: "Marked" },
      { value: "leave.update", label: "Edited" },
      { value: "leave.delete", label: "Removed" },
    ],
  },
  {
    label: "Holidays & policies",
    options: [
      { value: "holiday.", label: "Company holidays" },
      { value: "weekend_policy.", label: "Company weekend policy" },
      { value: "user_holiday.", label: "Personal holidays" },
      { value: "user_weekend_policy.", label: "Personal weekend policy" },
    ],
  },
  {
    label: "Accounts & access",
    options: [
      { value: "user.", label: "All account events" },
      { value: "user.register", label: "Registered" },
      { value: "user.email.", label: "Email verified" },
      { value: "user.password.", label: "Password changed / reset" },
      { value: "profile.update", label: "Profile updated" },
      { value: "admin.", label: "Admin granted / revoked" },
      { value: "settings.", label: "Sign-up settings" },
    ],
  },
  {
    label: "Notes",
    options: [
      { value: "note.", label: "All note changes" },
      { value: "note.delete", label: "Note deleted" },
      { value: "note.admin_update", label: "Note edited by admin" },
    ],
  },
];

const ACTION_LABEL: Record<string, string> = {
  "worklog.bulk_create": "Sessions added",
  "worklog.bulk_replace": "Day sessions replaced",
  "worklog.update": "Session edited",
  "worklog.delete": "Session deleted",
  "day.clear": "Day cleared",
  "session.merge": "Sessions merged",
  "session.terminate": "Previous session closed",
  "break.add": "Break added",
  "note.delete": "Note deleted",
  "note.admin_update": "Note edited by admin",
  "admin.grant": "Admin access granted",
  "admin.revoke": "Admin access revoked",
  "timer.admin_stop": "Timer stopped by admin",
  "timer.cleanup_zombies": "Zombie sessions fixed",
  "timer.auto_stop": "Timer auto-stopped",
  "holiday.create": "Holiday added",
  "holiday.update": "Holiday updated",
  "holiday.delete": "Holiday deleted",
  "weekend_policy.update": "Weekend policy updated",
  "user_holiday.create": "Personal holiday added",
  "user_holiday.update": "Personal holiday updated",
  "user_holiday.delete": "Personal holiday deleted",
  "user_weekend_policy.update": "Personal weekend policy updated",
  "profile.update": "Profile updated",
  "user.password.change": "Password changed",
  "user.password.reset": "Password reset",
  "user.register": "Account registered",
  "user.email.verify": "Email verified",
  "user.email.verify_admin": "Email marked verified by admin",
  "settings.signup.update": "Sign-up settings changed",
  "leave.create": "Leave marked",
  "leave.update": "Leave edited",
  "leave.delete": "Leave removed",
  // From the old approval workflow (kept so older log entries still read well)
  "leave.request": "Leave requested",
  "leave.cancel": "Leave cancelled",
  "leave.approve": "Leave approved",
  "leave.reject": "Leave rejected",
};

/** Human label for an action code ("worklog.update" → "Session edited"). */
export function actionLabel(action: string): string {
  if (ACTION_LABEL[action]) return ACTION_LABEL[action];
  const pretty = action.replace(/[._]+/g, " ").trim();
  return pretty ? pretty[0].toUpperCase() + pretty.slice(1) : action;
}

/** Area of an action, used for the badge colour ("worklog", "leave" …). */
export function actionArea(action: string): string {
  const head = action.split(".")[0];
  if (head === "day" || head === "session" || head === "break") return "worklog";
  if (head === "user_holiday" || head === "weekend_policy" || head === "user_weekend_policy") return "holiday";
  if (head === "profile" || head === "admin" || head === "settings") return "user";
  return head;
}

/** "camelCase_key" → "Camel case key". */
export function fieldLabel(key: string): string {
  const spaced = key
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : key;
}

const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ValueFormatOptions {
  timeFormat?: string;
}

/** Display form of one JSON value. */
export function formatValue(value: unknown, opts: ValueFormatOptions = {}): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString() : String(value);
  if (typeof value === "string") {
    if (ISO_DATETIME_RE.test(value)) {
      const d = new Date(value);
      if (!isNaN(d.getTime())) {
        // UTC midnight = a stored calendar day.
        if (value.includes("T00:00:00.000Z")) return value.slice(0, 10);
        return d.toLocaleString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: opts.timeFormat !== "24h",
        });
      }
    }
    if (DATE_KEY_RE.test(value)) return value;
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "none";
    if (value.every((v) => v === null || ["string", "number", "boolean"].includes(typeof v))) {
      return value.map((v) => formatValue(v, opts)).join(", ");
    }
    return `${value.length} item${value.length === 1 ? "" : "s"}`;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** { from, to } diff produced by diffFields(). */
export function isDiff(v: unknown): v is { from: unknown; to: unknown } {
  return isPlainObject(v) && "from" in v && "to" in v && Object.keys(v).length === 2;
}

/** A work-session summary ({ punchIn, punchOut, id? }). */
export function isSessionSummary(v: unknown): v is { punchIn: string; punchOut: string | null; id?: string } {
  return isPlainObject(v) && typeof v.punchIn === "string" && "punchOut" in v;
}

export type DetailEntry =
  | { kind: "diff"; label: string; from: string; to: string }
  | { kind: "value"; label: string; value: string }
  | { kind: "list"; label: string; items: string[] };

function formatClock(iso: string | null, timeFormat?: string): string {
  if (!iso) return "running";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: timeFormat !== "24h" });
}

/** "12 Mar, 09:00 – 18:30" for a session summary. */
export function formatSession(
  s: { punchIn: string; punchOut: string | null },
  opts: ValueFormatOptions = {},
): string {
  const d = new Date(s.punchIn);
  const day = isNaN(d.getTime()) ? "" : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, `;
  return `${day}${formatClock(s.punchIn, opts.timeFormat)} – ${formatClock(s.punchOut, opts.timeFormat)}`;
}

function describeItem(v: unknown, opts: ValueFormatOptions): string {
  if (isSessionSummary(v)) return formatSession(v, opts);
  if (isPlainObject(v)) {
    return Object.entries(v)
      .filter(([k]) => k !== "id")
      .map(([k, val]) => `${fieldLabel(k)}: ${isSessionSummary(val) ? formatSession(val, opts) : formatValue(val, opts)}`)
      .join(" · ");
  }
  return formatValue(v, opts);
}

/** Flattens an audit `details` object into display rows. */
export function describeDetails(details: unknown, opts: ValueFormatOptions = {}, prefix = ""): DetailEntry[] {
  if (details === null || details === undefined) return [];
  if (!isPlainObject(details)) {
    return [{ kind: "value", label: prefix || "Details", value: describeItem(details, opts) }];
  }
  const out: DetailEntry[] = [];
  for (const [key, value] of Object.entries(details)) {
    const label = prefix ? `${prefix} › ${fieldLabel(key)}` : fieldLabel(key);
    if (isDiff(value)) {
      const from = isSessionSummary(value.from) ? formatSession(value.from, opts) : formatValue(value.from, opts);
      const to = isSessionSummary(value.to) ? formatSession(value.to, opts) : formatValue(value.to, opts);
      out.push({ kind: "diff", label, from, to });
    } else if (isSessionSummary(value)) {
      out.push({ kind: "value", label, value: formatSession(value, opts) });
    } else if (Array.isArray(value) && value.some((v) => isPlainObject(v))) {
      out.push({ kind: "list", label, items: value.map((v) => describeItem(v, opts)) });
    } else if (isPlainObject(value)) {
      const nested = describeDetails(value, opts, label);
      if (nested.length) out.push(...nested);
      else out.push({ kind: "value", label, value: "—" });
    } else {
      out.push({ kind: "value", label, value: formatValue(value, opts) });
    }
  }
  return out;
}

/** Name or email of an audit actor / target; "System" for a null actor. */
export function personLabel(p: AuditPerson | null, fallback = "System"): string {
  if (!p) return fallback;
  return p.name || p.email || "Deleted user";
}
