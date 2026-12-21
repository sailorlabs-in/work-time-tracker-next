import { formatDuration, MS_PER_MINUTE } from "@/lib/time";

export type TimeFormat = "12h" | "24h";

/** "HH:MM" on the local calendar day of `referenceMs` → epoch ms. */
export function timeStrToMs(timeStr: string, referenceMs: number): number {
  const [h, m] = timeStr.split(":").map(Number);
  const d = new Date(referenceMs);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** Epoch ms → "HH:MM" (local) for <input type="time">. */
export function toTimeInputValue(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Epoch ms → "YYYY-MM-DDTHH:MM" (local) for <input type="datetime-local">. */
export function toDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${date}T${toTimeInputValue(ms)}`;
}

/** "1hr 30min Overtime" */
export function formatOtLabel(minutes: number): string {
  if (minutes <= 0) return "0 min";
  return `${formatDuration(minutes * MS_PER_MINUTE, { style: "long" })} Overtime`;
}
