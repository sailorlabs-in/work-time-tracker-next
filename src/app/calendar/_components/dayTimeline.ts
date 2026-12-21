import { eventDayKey } from "./dayStats";
import type { CalendarEvent } from "./types";

export interface TimelineItem {
  key: string;
  type: "work" | "break";
  start: string;
  end: string | null;
  durationMs: number;
  isActive?: boolean;
  logId?: string;
  previousLogId?: string;
  nextLogId?: string;
  position: "first" | "middle" | "last" | "only";
}

const byStart = (a: CalendarEvent, b: CalendarEvent) =>
  new Date(a.start).getTime() - new Date(b.start).getTime();

/**
 * Work sessions of one local day, with the breaks between them, in order.
 * Sessions are attributed to the local day of their punch-in.
 */
export function buildDayTimeline(events: CalendarEvent[], date: string, now: number = Date.now()) {
  const dayEvents = events.filter((e) => e.start && eventDayKey(e.start) === date).sort(byStart);
  const workEvents = dayEvents.filter((e) => e.extendedProps.type === "work");

  const workItems: TimelineItem[] = workEvents.map((e, idx) => {
    const startMs = new Date(e.start).getTime();
    const endMs = e.end ? new Date(e.end).getTime() : now;
    let position: TimelineItem["position"] = "only";
    if (workEvents.length > 1) {
      if (idx === 0) position = "first";
      else if (idx === workEvents.length - 1) position = "last";
      else position = "middle";
    }
    return {
      key: e.id,
      type: "work" as const,
      start: e.start,
      end: e.end || null,
      durationMs: Math.max(0, endMs - startMs),
      isActive: Boolean(e.extendedProps.isActive),
      logId: e.extendedProps.log?.id,
      previousLogId: e.extendedProps.previousLogId,
      nextLogId: e.extendedProps.nextLogId,
      position,
    };
  });

  const timeline: TimelineItem[] = [];
  for (let i = 0; i < workItems.length; i++) {
    const curr = workItems[i];
    if (i > 0) {
      const prev = workItems[i - 1];
      const prevEndMs = prev.end ? new Date(prev.end).getTime() : new Date(prev.start).getTime();
      const currStartMs = new Date(curr.start).getTime();
      const gapMs = currStartMs - prevEndMs;

      if (gapMs >= 1000) {
        // Prefer the server's break event when there is one
        const breakEvent = dayEvents.find(
          (e) =>
            e.extendedProps.type === "break" &&
            (e.extendedProps.previousLogId === prev.logId ||
              Math.abs(new Date(e.start).getTime() - prevEndMs) < 60000),
        );

        timeline.push({
          key: breakEvent?.id || `break-${prev.key}-${curr.key}`,
          type: "break",
          start: breakEvent?.start || prev.end || prev.start,
          end: breakEvent?.end || curr.start,
          durationMs: breakEvent
            ? Math.max(
                0,
                (breakEvent.end ? new Date(breakEvent.end).getTime() : currStartMs) -
                  new Date(breakEvent.start).getTime(),
              )
            : gapMs,
          isActive: false,
          previousLogId: prev.logId,
          nextLogId: curr.logId,
          position: "middle",
        });
      }
    }
    timeline.push(curr);
  }

  const totalWork = timeline.filter((t) => t.type === "work").reduce((s, t) => s + t.durationMs, 0);
  const totalBreak = timeline.filter((t) => t.type === "break").reduce((s, t) => s + t.durationMs, 0);
  const hasActiveWork = timeline.some((t) => t.isActive && t.type === "work");

  return { workItems, timeline, totalWork, totalBreak, hasActiveWork };
}
