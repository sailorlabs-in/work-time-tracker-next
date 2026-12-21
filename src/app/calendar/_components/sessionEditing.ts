import { timeToMinutes } from "@/lib/time";

export interface EditableSession {
  id: string;
  punchIn: string; // "HH:mm"
  punchOut: string; // "HH:mm"
}

export function genId(): string {
  return Math.random().toString(36).slice(2);
}

/** "HH:mm" → minutes; empty / partial input counts as 0. */
export function toMin(t: string): number {
  if (!t) return 0;
  const v = timeToMinutes(t);
  return Number.isFinite(v) ? v : 0;
}

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** A new session starting 30 min after the last one, lasting an hour (clamped to the day). */
export function nextSession(sessions: EditableSession[]): EditableSession {
  const last = sessions[sessions.length - 1];
  const inMin = Math.min(toMin(last?.punchOut || "18:00") + 30, 23 * 60 + 59);
  const outMin = Math.min(inMin + 60, 23 * 60 + 59);
  return { id: genId(), punchIn: hhmm(inMin), punchOut: hhmm(outMin) };
}

export function summarizeSessions(sessions: EditableSession[]): { workMs: number; breakMs: number } {
  let workMs = 0;
  let breakMs = 0;
  sessions.forEach((s, i) => {
    const inMin = toMin(s.punchIn);
    const outMin = toMin(s.punchOut);
    if (outMin > inMin) workMs += (outMin - inMin) * 60000;
    const next = sessions[i + 1];
    if (next) {
      const gap = toMin(next.punchIn) - outMin;
      if (gap > 0) breakMs += gap * 60000;
    }
  });
  return { workMs, breakMs };
}

/** Returns a user-facing error, or null when the sessions are valid. */
export function validateSessions(sessions: EditableSession[]): string | null {
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    if (!s.punchIn || !s.punchOut) return `Session ${i + 1}: punch-in and punch-out are required.`;
    if (toMin(s.punchOut) <= toMin(s.punchIn)) return `Session ${i + 1}: punch-out must be after punch-in.`;
    if (i > 0 && toMin(s.punchIn) < toMin(sessions[i - 1].punchOut)) {
      return `Session ${i + 1} overlaps with session ${i}.`;
    }
  }
  return null;
}

/** Local wall-clock times on `date` → ISO payload for POST /api/worklog (type "bulk"). */
export function toBulkPayload(date: string, sessions: EditableSession[]) {
  return sessions.map((s) => {
    const punchIn = new Date(`${date}T${s.punchIn}:00`);
    const punchOut = new Date(`${date}T${s.punchOut}:00`);
    const totalHours = (punchOut.getTime() - punchIn.getTime()) / 3600000;
    return {
      punchIn: punchIn.toISOString(),
      punchOut: punchOut.toISOString(),
      totalHours: parseFloat(totalHours.toFixed(4)),
    };
  });
}
